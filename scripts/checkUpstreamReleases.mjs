import { isMain, requireValue } from "./release/utils.mjs";

const UPSTREAMS = [
  { name: "browserslist", repository: "browserslist/browserslist" },
  { name: "@mdn/browser-compat-data", repository: "mdn/browser-compat-data" },
];
const REPOSITORY_PATTERN = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const STABLE_VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export async function main(env = process.env, dependencies = {}) {
  const token = requireValue("GITHUB_TOKEN", env.GITHUB_TOKEN);
  const repository = requireValue("GITHUB_REPOSITORY", env.GITHUB_REPOSITORY);
  if (!REPOSITORY_PATTERN.test(repository)) throw new Error("Invalid GITHUB_REPOSITORY");
  const fetchImpl = dependencies.fetch || fetch;
  const options = { token, fetch: fetchImpl };
  const issues = await listIssues(repository, options);
  const checks = UPSTREAMS.map((upstream) => checkUpstream(upstream, repository, issues, options));
  const results = await Promise.allSettled(checks);
  const failures = results.filter((result) => result.status === "rejected");
  if (failures.length === 0) return;
  const errors = failures.map((failure) => failure.reason);
  const message = errors.map((error) => error.message).join("\n");
  throw new AggregateError(errors, message);
}

async function listIssues(repository, options) {
  let issues = [];
  let page = 1;
  while (true) {
    const path = `/repos/${repository}/issues?state=all&per_page=100&page=${page}`;
    const batch = await githubRequest(path, options);
    if (!Array.isArray(batch)) throw new Error("Invalid GitHub issue list");
    issues = issues.concat(batch);
    if (batch.length < 100) break;
    page += 1;
  }
  return issues.filter((issue) => !issue.pull_request);
}

async function checkUpstream(upstream, repository, issues, options) {
  const release = await getLatestRelease(upstream, options);
  if (!release) return;
  const marker = `<!-- es-check-upstream:${upstream.name} -->`;
  const tracked = issues.filter((issue) => {
    const isWorkflowIssue = issue.user?.login === "github-actions[bot]";
    const hasMarker = issue.body?.includes(marker);
    return isWorkflowIssue && hasMarker;
  });
  const versionMarker = `<!-- es-check-release:${release.version} -->`;
  const isRecorded = tracked.some((issue) => issue.body.includes(versionMarker));
  if (isRecorded) return;
  const openIssue = tracked.find((issue) => issue.state === "open");
  const entry = `- [ ] Review [${upstream.name} ${release.version}](${release.url}) for required es-check API or compatibility updates.\n${versionMarker}`;
  return writeReviewIssue({ repository, upstream, marker, openIssue, entry }, options);
}

async function getLatestRelease(upstream, options) {
  const path = `/repos/${upstream.repository}/releases/latest`;
  const release = await githubRequest(path, options);
  const isUnpublished = release.draft || release.prerelease;
  if (isUnpublished) return null;
  const tag = requireValue("release tag", release.tag_name);
  if (!STABLE_VERSION_PATTERN.test(tag)) throw new Error(`Invalid stable release: ${tag}`);
  const version = tag.replace(/^v/, "");
  const url = `https://github.com/${upstream.repository}/releases/tag/${tag}`;
  return { version, url };
}

async function writeReviewIssue({ repository, upstream, marker, openIssue, entry }, options) {
  const path = `/repos/${repository}/issues`;
  if (openIssue) {
    const body = `${openIssue.body}\n\n${entry}`;
    return githubRequest(`${path}/${openIssue.number}`, options, "PATCH", { body });
  }
  const title = `Review ${upstream.name} for es-check API updates`;
  const body = `${marker}\n\nReview whether upstream releases require updates to es-check's API coverage or browser mappings.\n\n${entry}`;
  return githubRequest(path, options, "POST", { title, body });
}

async function githubRequest(path, options, method = "GET", payload) {
  const url = `https://api.github.com${path}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${options.token}`,
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const signal = AbortSignal.timeout(30_000);
  const response = await options.fetch(url, { method, headers, body, signal });
  if (!response.ok) throw new Error(`GitHub ${method} ${path} failed (${response.status})`);
  return response.json();
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
