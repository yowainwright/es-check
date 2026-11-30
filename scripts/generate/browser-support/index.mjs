#!/usr/bin/env node

import { writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { format } from "oxfmt";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));

const bcd = require("@mdn/browser-compat-data");
const { ES_GLOBAL_MIN_VERSION } = require("../../../lib/constants/es");
const {
  BROWSER_SUPPORT_BROWSERS,
  FEATURE_BCD_PATHS,
} = require("../../../lib/constants/browserslist/constants");

const GLOBAL_BCD_PREFIX = "javascript.builtins.";
const VERSION_PATTERN = /^\d+(\.\d+)*$/;

async function main() {
  const browserSupport = generateBrowserSupport();
  const bcdVersion = bcd.__meta.version;
  const outputPath = getOutputPath();
  const source = createModuleTemplate(browserSupport, bcdVersion);
  const formatted = await format(outputPath, source);
  if (formatted.errors.length > 0) throw new Error("Cannot format generated browser support");
  writeFileSync(outputPath, formatted.code);
}

function generateBrowserSupport() {
  const featurePaths = collectFeaturePaths();
  const browserSupport = {};

  for (const [featureName, bcdPath] of Object.entries(featurePaths)) {
    const compatData = getNestedProperty(bcd, bcdPath);
    const resolved = resolveSupport(compatData);
    if (!resolved) {
      throw new Error(`No browser-compat-data found for ${featureName} at ${bcdPath}`);
    }
    browserSupport[featureName] = resolved;
  }

  return browserSupport;
}

function getNestedProperty(obj, path) {
  return path.split(".").reduce((current, key) => current && current[key], obj);
}

function collectFeaturePaths() {
  const globalPaths = Object.fromEntries(
    Object.keys(ES_GLOBAL_MIN_VERSION).map((name) => [name, `${GLOBAL_BCD_PREFIX}${name}`]),
  );
  return Object.assign({}, globalPaths, FEATURE_BCD_PATHS);
}

function resolveSupportPeriods(statements) {
  const standard = statements.filter(isStandardSupport);
  const hasRemoval = standard.some((statement) => Boolean(statement.version_removed));
  if (!hasRemoval) return pickEarliestVersion(standard);
  const periods = standard.map(normalizeSupportPeriod).filter(Boolean);
  if (periods.length === 0) return false;
  const sortedPeriods = periods.toSorted((a, b) =>
    compareVersions(String(a.version_added), String(b.version_added)),
  );
  return sortedPeriods;
}

function normalizeSupportPeriod(statement) {
  const added = normalizeVersion(statement.version_added);
  if (added === false) return null;
  const period = { version_added: added };
  if (!statement.version_removed) return period;
  const removed = normalizeVersion(statement.version_removed);
  if (removed === false) return null;
  period.version_removed = removed;
  return period;
}

function normalizeVersion(versionAdded) {
  const isUnknownButSupported = versionAdded === true;
  if (isUnknownButSupported) return true;

  const isUnsupported = [false, null, undefined].includes(versionAdded);
  if (isUnsupported) return false;

  const isPreview = versionAdded === "preview";
  if (isPreview) return false;

  const stripped = String(versionAdded).replace(/^≤/, "");
  const isValid = VERSION_PATTERN.test(stripped);
  return isValid ? stripped : false;
}

function compareVersions(a, b) {
  const aParts = a.split(".").map(Number);
  const bParts = b.split(".").map(Number);
  const length = Math.max(aParts.length, bParts.length);

  let index = 0;
  while (index < length) {
    const diff = (aParts[index] || 0) - (bParts[index] || 0);
    if (diff !== 0) return diff;
    index += 1;
  }

  return 0;
}

function isStandardSupport(statement) {
  const hasFlags = Boolean(statement.flags);
  const hasAlternateName = Boolean(statement.alternative_name);
  const hasPrefix = Boolean(statement.prefix);
  const isPartial = Boolean(statement.partial_implementation);
  const hasNonstandardSupport = hasFlags || hasAlternateName || hasPrefix || isPartial;
  return !hasNonstandardSupport;
}

function pickEarliestVersion(statements) {
  const candidates = statements
    .filter(isStandardSupport)
    .map((statement) => normalizeVersion(statement.version_added));

  const hasUnknownSupport = candidates.includes(true);
  if (hasUnknownSupport) return true;

  const versions = candidates.filter((candidate) => typeof candidate === "string");
  const hasNoVersion = versions.length === 0;
  if (hasNoVersion) return false;

  return versions.reduce((earliest, version) =>
    compareVersions(version, earliest) < 0 ? version : earliest,
  );
}

function resolveSupport(compatData) {
  const support = compatData?.__compat?.support;
  if (!support) return null;

  const entries = BROWSER_SUPPORT_BROWSERS.map((browser) => {
    const statements = support[browser];
    if (!statements) return null;
    return [browser, resolveSupportPeriods([].concat(statements))];
  }).filter(Boolean);

  const hasNoEntries = entries.length === 0;
  if (hasNoEntries) return null;

  return Object.fromEntries(entries);
}

function createModuleTemplate(browserSupport, bcdVersion) {
  const sortedFeatures = Object.keys(browserSupport).sort();
  const sharedSupport = collectSharedSupport(browserSupport, sortedFeatures);
  const declarations = formatSharedSupport(sharedSupport);
  const body = sortedFeatures
    .map((featureName) => formatFeatureRow(featureName, browserSupport[featureName], sharedSupport))
    .join("\n");

  return `// Generated from @mdn/browser-compat-data ${bcdVersion}; run pnpm scripts:generate:browser-support.
${declarations}
const FEATURE_BROWSER_SUPPORT = {
${body}
};

module.exports = { FEATURE_BROWSER_SUPPORT };
`;
}

function collectSharedSupport(browserSupport, sortedFeatures) {
  const groups = new Map();
  sortedFeatures.forEach((featureName) => {
    const support = browserSupport[featureName];
    const key = getSupportKey(support);
    if (!key) return;
    const name = `${featureName}Support`;
    const group = groups.get(key) || { name, support, count: 0 };
    group.count += 1;
    groups.set(key, group);
  });
  const repeated = Array.from(groups).filter(([, group]) => group.count > 1);
  return new Map(repeated);
}

function formatSharedSupport(sharedSupport) {
  const declarations = Array.from(sharedSupport.values()).map(
    ({ name, support }) => `const ${name} = ${JSON.stringify(support)};`,
  );
  return declarations.join("\n");
}

function formatFeatureRow(featureName, support, sharedSupport) {
  const group = sharedSupport.get(getSupportKey(support));
  if (!group) return formatFeature(featureName, support);
  return `  ${featureName}: Object.assign({}, ${group.name}),`;
}

function getSupportKey(support) {
  const isPrimitive = Object.values(support).every((value) =>
    ["string", "boolean"].includes(typeof value),
  );
  if (!isPrimitive) return null;
  return JSON.stringify(support);
}

function formatFeature(featureName, support) {
  const lines = Object.entries(support).map(
    ([browser, version]) => `    ${browser}: ${formatVersion(version)},`,
  );
  return `  ${featureName}: {\n${lines.join("\n")}\n  },`;
}

function formatVersion(version) {
  if (Array.isArray(version)) return JSON.stringify(version);
  if (typeof version === "string") return `"${version}"`;
  return String(version);
}

function getOutputPath() {
  return join(__dirname, "../../../lib/constants/browserslist/support/index.js");
}

await main();
