"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const brewModule = import("../../../../scripts/release/brew.mjs");
const BREW_SCRIPT = resolve(__dirname, "../../../../scripts/release/brew.mjs");
const TARBALL_URL = "https://registry.npmjs.org/es-check/-/es-check-9.9.1.tgz";
const METADATA = {
  name: "es-check",
  version: "9.9.1",
  dist: {
    tarball: TARBALL_URL,
    integrity:
      "sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==",
  },
};
const PREPARE_OUTPUT = [
  "version=0.0.0",
  "url=https://registry.npmjs.org/es-check/-/es-check-0.0.0.tgz",
  "sha256=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  "",
].join("\n");

async function withFiles(callback, version = "9.9.1") {
  const directory = mkdtempSync(join(tmpdir(), "es-check-brew-"));
  const manifestPath = join(directory, "package.json");
  const inventoryPath = join(directory, "es-check.json");
  writeFileSync(manifestPath, JSON.stringify({ version }));
  try {
    return await callback({ directory, manifestPath, inventoryPath });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function registryFetch(metadata = METADATA, tarball = "abc", version = "9.9.1") {
  const metadataUrl = `https://registry.npmjs.org/es-check/${version}`;
  const tarballUrl = `https://registry.npmjs.org/es-check/-/es-check-${version}.tgz`;
  return async (url) => {
    if (url === metadataUrl) return Response.json(metadata);
    assert.equal(url, tarballUrl);
    return new Response(tarball);
  };
}

test("Homebrew command prepares verified release outputs from its manifest", async () => {
  const { main } = await brewModule;
  await withFiles(async ({ directory, manifestPath }) => {
    const outputPath = join(directory, "github-output");
    const version = "0.0.0";
    const tarball = "https://registry.npmjs.org/es-check/-/es-check-0.0.0.tgz";
    const dist = Object.assign({}, METADATA.dist, { tarball });
    const metadata = Object.assign({}, METADATA, { version, dist });
    const fetch = registryFetch(metadata, "abc", version);
    const run = () => ({ status: 0, stdout: version, stderr: "" });
    const log = () => {};
    const env = { VERSION: "v0.0.0", GITHUB_OUTPUT: outputPath };
    await main([], env, { manifestPath, fetch, run, log });
    assert.equal(readFileSync(outputPath, "utf8"), PREPARE_OUTPUT);
  }, "0.0.0");
});

test("Homebrew command stops without outputs when the npm check fails", async () => {
  const { main } = await brewModule;
  await withFiles(async ({ directory, manifestPath }) => {
    const outputPath = join(directory, "github-output");
    const run = (command, args) => {
      assert.equal(command, "npm");
      assert.deepEqual(args, ["view", "es-check@9.9.1", "version"]);
      throw new Error("npm unavailable");
    };
    const fetch = () => assert.fail("must wait for npm before downloading");
    const env = { VERSION: "9.9.1", GITHUB_OUTPUT: outputPath };
    await assert.rejects(main(["prepare"], env, { manifestPath, run, fetch }), /npm unavailable/);
    assert.equal(existsSync(outputPath), false);
  });
});

test("Homebrew command rejects a tag mismatch before checking npm", async () => {
  const { main } = await brewModule;
  await withFiles(async ({ manifestPath }) => {
    const run = () => assert.fail("must reject before checking npm");
    const env = { VERSION: "0.0.0" };
    await assert.rejects(main(["prepare"], env, { manifestPath, run }), /does not match/);
  });
});

test("Homebrew command rejects unsupported commands", async () => {
  const { main } = await brewModule;
  await assert.rejects(main(["unknown"], { VERSION: "9.9.1" }), /Unknown command/);
});

test("Homebrew inventory command requires its output path", async () => {
  const { main } = await brewModule;
  await assert.rejects(main(["inventory"], { VERSION: "9.9.1" }), /INVENTORY_PATH/);
});

test("Homebrew CLI reports command errors with a failing exit status", () => {
  const env = Object.assign({}, process.env, { VERSION: "9.9.1" });
  const result = spawnSync(process.execPath, [BREW_SCRIPT, "unknown"], {
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown command/);
  assert.equal(result.stdout, "");
});

test("Homebrew version validation accepts stable release tags", async () => {
  const { validateStableVersion } = await brewModule;
  assert.equal(validateStableVersion("v9.9.1"), "9.9.1");
  assert.equal(validateStableVersion("0.0.0"), "0.0.0");
});

test("Homebrew version validation rejects prereleases and malformed versions", async () => {
  const { validateStableVersion } = await brewModule;
  const invalid = ["9.9.1-beta.0", "9.9.1+build", "09.9.1", "9.9", "release/latest", "9.9.1\n"];
  invalid.forEach((version) => {
    assert.throws(() => validateStableVersion(version), /Invalid|one line/);
  });
});

test("Homebrew preparation verifies npm integrity and hashes the published bytes", async () => {
  const { prepareBrewRelease } = await brewModule;
  await withFiles(async ({ manifestPath }) => {
    const result = await prepareBrewRelease(
      { version: "v9.9.1", manifestPath },
      { fetch: registryFetch() },
    );
    assert.deepEqual(result, {
      version: "9.9.1",
      url: TARBALL_URL,
      sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
  });
});

test("Homebrew preparation rejects bytes that differ from npm metadata", async () => {
  const { prepareBrewRelease } = await brewModule;
  await withFiles(async ({ manifestPath }) => {
    const inputs = { version: "9.9.1", manifestPath };
    const dependencies = { fetch: registryFetch(METADATA, "different") };
    await assert.rejects(prepareBrewRelease(inputs, dependencies), /integrity/);
  });
});

test("Homebrew preparation rejects a release tag that differs from its manifest", async () => {
  const { prepareBrewRelease } = await brewModule;
  await withFiles(async ({ manifestPath }) => {
    const inputs = { version: "9.9.2", manifestPath };
    const dependencies = { fetch: () => assert.fail("must reject before fetching") };
    await assert.rejects(prepareBrewRelease(inputs, dependencies), /does not match/);
  });
});

test("Homebrew preparation rejects unexpected registry identity or tarball URLs", async () => {
  const { prepareBrewRelease } = await brewModule;
  const otherTarball = Object.assign({}, METADATA.dist, {
    tarball: "https://example.invalid/file.tgz",
  });
  const invalid = [
    Object.assign({}, METADATA, { name: "other" }),
    Object.assign({}, METADATA, { version: "9.9.0" }),
    Object.assign({}, METADATA, { dist: otherTarball }),
  ];
  await withFiles(async ({ manifestPath }) => {
    for (const metadata of invalid) {
      const inputs = { version: "9.9.1", manifestPath };
      await assert.rejects(
        prepareBrewRelease(inputs, { fetch: registryFetch(metadata) }),
        /metadata/,
      );
    }
  });
});

test("Homebrew preparation fails when the registry cannot provide the release", async () => {
  const { prepareBrewRelease } = await brewModule;
  await withFiles(async ({ manifestPath }) => {
    const inputs = { version: "9.9.1", manifestPath };
    const dependencies = { fetch: async () => new Response("missing", { status: 404 }) };
    await assert.rejects(prepareBrewRelease(inputs, dependencies), /404/);
  });
});

test("Homebrew inventory command preserves the npm packaging configuration", async () => {
  const { main } = await brewModule;
  await withFiles(async ({ inventoryPath }) => {
    const original = {
      name: "es-check",
      repo: "yowainwright/es-check",
      version: "9.6.4",
      managed: false,
    };
    writeFileSync(inventoryPath, JSON.stringify(original));
    await main(["inventory"], { VERSION: "9.9.1", INVENTORY_PATH: inventoryPath });
    const expected = Object.assign({}, original, { version: "9.9.1" });
    assert.deepEqual(JSON.parse(readFileSync(inventoryPath)), expected);
  });
});

test("Homebrew inventory updates reject binary-managed or unrelated packages", async () => {
  const { updateBrewInventory } = await brewModule;
  const inventories = [
    { name: "es-check", repo: "yowainwright/es-check", managed: true },
    { name: "other", repo: "yowainwright/es-check", managed: false },
    { name: "es-check", repo: "someone/other", managed: false },
  ];
  await withFiles(async ({ inventoryPath }) => {
    inventories.forEach((inventory) => {
      const original = JSON.stringify(inventory);
      writeFileSync(inventoryPath, original);
      assert.throws(() => updateBrewInventory({ inventoryPath, version: "9.9.1" }), /npm formula/);
      assert.equal(readFileSync(inventoryPath, "utf8"), original);
    });
  });
});
