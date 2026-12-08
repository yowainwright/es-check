"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { resolve } = require("node:path");
const { test } = require("node:test");

const script = import("../../../scripts/checkUpstreamReleases.mjs");
const UPSTREAM_SCRIPT = resolve(__dirname, "../../../scripts/checkUpstreamReleases.mjs");
const ENV = { GITHUB_REPOSITORY: "owner/es-check", GITHUB_TOKEN: randomUUID() };
const BROWSERSLIST_PATH = "/repos/browserslist/browserslist/releases/latest";
const MDN_PATH = "/repos/mdn/browser-compat-data/releases/latest";
const RELEASES = {
  [BROWSERSLIST_PATH]: { tag_name: "4.29.6", draft: false, prerelease: false },
  [MDN_PATH]: { tag_name: "v8.1.12", draft: false, prerelease: false },
};
const BROWSERSLIST_MARKER = "<!-- es-check-upstream:browserslist -->";
const MDN_MARKER = "<!-- es-check-upstream:@mdn/browser-compat-data -->";

function createApi(issues = [], overrides = {}) {
  const releases = Object.assign({}, RELEASES, overrides);
  const api = { writes: [] };
  const fetch = async (url, options) => {
    const parsed = new URL(url);
    if (options.method !== "GET") return recordWrite(parsed.pathname, options, api);
    if (parsed.pathname === "/repos/owner/es-check/issues") {
      const page = Number(parsed.searchParams.get("page"));
      const offset = (page - 1) * 100;
      return Response.json(issues.slice(offset, offset + 100));
    }
    const release = releases[parsed.pathname];
    assert.ok(release, `Unexpected request: ${url}`);
    if (release instanceof Response) return release;
    return Response.json(release);
  };
  return Object.assign(api, { fetch });
}

function recordWrite(path, options, api) {
  const payload = JSON.parse(options.body);
  const write = Object.assign({ path, method: options.method }, payload);
  api.writes = api.writes.concat(write);
  const number = api.writes.length;
  return Response.json({ number });
}

function trackedIssue(number, state, marker, version, login = "github-actions[bot]") {
  const body = `${marker}\nHuman review notes.\n<!-- es-check-release:${version} -->`;
  const user = { login };
  return { number, state, body, user };
}

test("upstream checks create separate API review issues for stable patch releases", async () => {
  const { main } = await script;
  const api = createApi();
  await main(ENV, api);
  assert.equal(api.writes.length, 2);
  assert.deepEqual(
    api.writes.map((write) => write.method),
    ["POST", "POST"],
  );
  assert.deepEqual(
    api.writes.map((write) => write.path),
    ["/repos/owner/es-check/issues", "/repos/owner/es-check/issues"],
  );
  assert.match(api.writes[0].title, /browserslist/);
  assert.match(
    api.writes[0].body,
    /https:\/\/github.com\/browserslist\/browserslist\/releases\/tag\/4.29.6/,
  );
  assert.match(api.writes[1].title, /@mdn\/browser-compat-data/);
  assert.match(
    api.writes[1].body,
    /https:\/\/github.com\/mdn\/browser-compat-data\/releases\/tag\/v8.1.12/,
  );
  assert.match(api.writes[1].body, /API coverage/);
});

test("upstream checks append releases while preserving existing issue notes", async () => {
  const { main } = await script;
  const issues = [
    trackedIssue(10, "open", BROWSERSLIST_MARKER, "4.29.5"),
    trackedIssue(20, "open", MDN_MARKER, "8.1.11"),
  ];
  const api = createApi(issues);
  await main(ENV, api);
  assert.deepEqual(
    api.writes.map((write) => write.method),
    ["PATCH", "PATCH"],
  );
  assert.deepEqual(
    api.writes.map((write) => write.path),
    ["/repos/owner/es-check/issues/10", "/repos/owner/es-check/issues/20"],
  );
  api.writes.forEach((write, index) => assert.ok(write.body.startsWith(issues[index].body)));
  assert.match(api.writes[0].body, /es-check-release:4.29.6/);
  assert.match(api.writes[1].body, /es-check-release:8.1.12/);
  assert.equal(api.writes[0].title, undefined);
});

test("upstream checks leave recorded releases untouched in open or closed issues", async () => {
  const { main } = await script;
  const issues = [
    trackedIssue(10, "open", BROWSERSLIST_MARKER, "4.29.6"),
    trackedIssue(20, "closed", MDN_MARKER, "8.1.12"),
  ];
  const api = createApi(issues);
  await main(ENV, api);
  assert.deepEqual(api.writes, []);
});

test("foreign-authored release markers cannot suppress an existing workflow review", async () => {
  const { main } = await script;
  const issues = [
    trackedIssue(1, "closed", BROWSERSLIST_MARKER, "4.29.6", "outside-contributor"),
    trackedIssue(2, "open", BROWSERSLIST_MARKER, "4.29.5"),
    trackedIssue(3, "closed", MDN_MARKER, "8.1.12"),
  ];
  const api = createApi(issues);
  await main(ENV, api);
  assert.equal(api.writes.length, 1);
  assert.equal(api.writes[0].method, "PATCH");
  assert.equal(api.writes[0].path, "/repos/owner/es-check/issues/2");
  assert.match(api.writes[0].body, /es-check-release:4.29.6/);
});

test("foreign-authored upstream markers cannot receive workflow review updates", async () => {
  const { main } = await script;
  const issues = [
    trackedIssue(1, "open", MDN_MARKER, "8.1.11", "outside-contributor"),
    trackedIssue(2, "closed", BROWSERSLIST_MARKER, "4.29.6"),
  ];
  const api = createApi(issues);
  await main(ENV, api);
  assert.equal(api.writes.length, 1);
  assert.equal(api.writes[0].method, "POST");
  assert.equal(api.writes[0].path, "/repos/owner/es-check/issues");
  assert.match(api.writes[0].title, /@mdn\/browser-compat-data/);
});

test("upstream checks create a new issue when a newer release follows a closed review", async () => {
  const { main } = await script;
  const issues = [
    trackedIssue(10, "closed", BROWSERSLIST_MARKER, "4.29.5"),
    trackedIssue(20, "closed", MDN_MARKER, "8.1.11"),
  ];
  const api = createApi(issues);
  await main(ENV, api);
  assert.equal(api.writes.length, 2);
  assert.ok(api.writes.every((write) => write.method === "POST"));
});

test("upstream checks find existing reviews beyond the first issue page", async () => {
  const { main } = await script;
  const unrelated = Array.from({ length: 100 }, (_, index) => ({ number: index, body: null }));
  const existing = trackedIssue(101, "open", BROWSERSLIST_MARKER, "4.29.6");
  const api = createApi(unrelated.concat(existing));
  await main(ENV, api);
  assert.equal(api.writes.length, 1);
  assert.match(api.writes[0].title, /@mdn\/browser-compat-data/);
});

test("upstream checks never treat pull requests as tracked review issues", async () => {
  const { main } = await script;
  const pullRequest = trackedIssue(10, "open", BROWSERSLIST_MARKER, "4.29.6");
  pullRequest.pull_request = { url: "https://api.github.com/repos/owner/es-check/pulls/10" };
  const api = createApi([pullRequest]);
  await main(ENV, api);
  assert.equal(api.writes.length, 2);
  assert.equal(api.writes[0].method, "POST");
});

test("upstream checks skip draft and prerelease results", async () => {
  const { main } = await script;
  const overrides = {
    [BROWSERSLIST_PATH]: { tag_name: "4.30.0", draft: true, prerelease: false },
    [MDN_PATH]: { tag_name: "next", draft: false, prerelease: true },
  };
  const api = createApi([], overrides);
  await main(ENV, api);
  assert.deepEqual(api.writes, []);
});

test("upstream checks continue checking MDN when Browserslist is unavailable", async () => {
  const { main } = await script;
  const unavailable = new Response("unavailable", { status: 503 });
  const api = createApi([], { [BROWSERSLIST_PATH]: unavailable });
  await assert.rejects(main(ENV, api), /503/);
  assert.equal(api.writes.length, 1);
  assert.match(api.writes[0].title, /@mdn\/browser-compat-data/);
});

test("upstream checks reject malformed stable release tags without posting them", async () => {
  const { main } = await script;
  const release = { tag_name: "release/latest", draft: false, prerelease: false };
  const api = createApi([], { [BROWSERSLIST_PATH]: release });
  await assert.rejects(main(ENV, api), /Invalid stable release/);
  assert.equal(api.writes.length, 1);
  assert.match(api.writes[0].title, /@mdn\/browser-compat-data/);
});

test("upstream checks stop before writing when listing issues fails", async () => {
  const { main } = await script;
  const fetch = async () => new Response("forbidden", { status: 403 });
  await assert.rejects(main(ENV, { fetch }), /403/);
});

test("upstream checks report issue write failures", async () => {
  const { main } = await script;
  const api = createApi();
  const fetch = async (url, options) => {
    if (options.method === "POST") return new Response("forbidden", { status: 403 });
    return api.fetch(url, options);
  };
  await assert.rejects(main(ENV, { fetch }), /403/);
});

test("upstream checks validate the repository and credentials before making requests", async () => {
  const { main } = await script;
  const fetch = () => assert.fail("must validate before making requests");
  await assert.rejects(main({}, { fetch }), /GITHUB_TOKEN|GITHUB_REPOSITORY/);
  const invalid = Object.assign({}, ENV, { GITHUB_REPOSITORY: "owner/repo/../../other" });
  await assert.rejects(main(invalid, { fetch }), /Invalid GITHUB_REPOSITORY/);
});

test("upstream checks reject malformed issue responses before writing", async () => {
  const { main } = await script;
  const fetch = async () => Response.json({ message: "Unexpected response" });
  await assert.rejects(main(ENV, { fetch }), /Invalid GitHub issue list/);
});

test("upstream checks create reviews through the default HTTP client", async (context) => {
  const { main } = await script;
  const api = createApi();
  context.mock.method(globalThis, "fetch", api.fetch);
  await main(ENV);
  assert.equal(api.writes.length, 2);
  assert.match(api.writes[0].title, /browserslist/);
  assert.match(api.writes[1].title, /@mdn\/browser-compat-data/);
});

test("upstream CLI reports missing credentials with a failing exit status", () => {
  const env = Object.assign({}, process.env, { GITHUB_TOKEN: "", GITHUB_REPOSITORY: "" });
  const result = spawnSync(process.execPath, [UPSTREAM_SCRIPT], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GITHUB_TOKEN is required/);
  assert.equal(result.stdout, "");
});
