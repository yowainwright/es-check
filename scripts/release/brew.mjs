import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { assertReleaseVersion } from "./publish.mjs";
import { waitForPackage } from "./test-published-release.mjs";
import { appendGithubOutput, isMain, normalizeVersion, requireValue } from "./utils.mjs";

const REGISTRY = "https://registry.npmjs.org/es-check";
const STABLE_VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export async function main([command = "prepare"], env = process.env, dependencies = {}) {
  const version = validateStableVersion(env.VERSION);
  if (command === "inventory") {
    const inventoryPath = requireValue("INVENTORY_PATH", env.INVENTORY_PATH);
    return updateBrewInventory({ inventoryPath, version });
  }
  if (command !== "prepare") throw new Error(`Unknown command: ${command}`);
  const manifestPath = dependencies.manifestPath;
  assertReleaseVersion(version, manifestPath);
  await waitForPackage(version, {}, dependencies);
  const release = await prepareBrewRelease({ version, manifestPath }, dependencies);
  Object.entries(release).forEach(([name, value]) => {
    appendGithubOutput(name, value, env.GITHUB_OUTPUT);
  });
  return release;
}

export async function prepareBrewRelease(inputs, dependencies = {}) {
  const version = validateStableVersion(inputs.version);
  assertReleaseVersion(version, inputs.manifestPath);
  const url = `${REGISTRY}/-/es-check-${version}.tgz`;
  const fetchImpl = dependencies.fetch || fetch;
  const response = await fetchPublished(`${REGISTRY}/${version}`, fetchImpl);
  const metadata = await response.json();
  validateMetadata(metadata, version, url);
  const tarball = await fetchPublished(url, fetchImpl);
  const content = Buffer.from(await tarball.arrayBuffer());
  verifyIntegrity(content, metadata.dist.integrity);
  const sha256 = createHash("sha256").update(content).digest("hex");
  return { version, url, sha256 };
}

export function updateBrewInventory({ inventoryPath, version }) {
  const normalizedVersion = validateStableVersion(version);
  const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));
  const isEsCheck = inventory.name === "es-check" && inventory.repo === "yowainwright/es-check";
  const isNpmFormula = inventory.managed === false;
  const isUnexpected = !isEsCheck || !isNpmFormula;
  if (isUnexpected) throw new Error("Expected the existing ES Check npm formula");
  const updated = Object.assign({}, inventory, { version: normalizedVersion });
  writeFileSync(inventoryPath, `${JSON.stringify(updated, null, 2)}\n`);
}

export function validateStableVersion(value) {
  const version = normalizeVersion(value);
  if (!STABLE_VERSION_PATTERN.test(version)) {
    throw new Error(`Invalid stable version: ${value}`);
  }
  return version;
}

async function fetchPublished(url, fetchImpl) {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`Unable to download npm release: ${response.status}`);
  return response;
}

function validateMetadata(metadata, version, url) {
  const matchesPackage = metadata.name === "es-check" && metadata.version === version;
  const matchesTarball = metadata.dist?.tarball === url;
  const isUnexpected = !matchesPackage || !matchesTarball;
  if (isUnexpected) throw new Error("Unexpected npm release metadata");
}

function verifyIntegrity(content, expected) {
  const digest = createHash("sha512").update(content).digest("base64");
  if (expected !== `sha512-${digest}`) throw new Error("npm tarball integrity mismatch");
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
