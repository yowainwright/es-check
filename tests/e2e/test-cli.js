#!/usr/bin/env node

const { execFileSync } = require("child_process");
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { createTestLogger } = require("../helpers");

const log = createTestLogger();

log.info("Testing CLI functionality...\n");

const esCheckPath = path.join(__dirname, "..", "..", "lib", "cli", "index.js");
const cliOptions = { encoding: "utf8", stdio: "pipe" };
const bundle = "./tests/fixtures/es15.js";
const modernNode = [esCheckPath, "--checkNode", "26", bundle];
const olderNode = [esCheckPath, "--checkNode", "18", bundle];
assert.match(execFileSync(process.execPath, modernNode, cliOptions), /Node\.js 26\./);
assert.throws(
  () => execFileSync(process.execPath, olderNode, cliOptions),
  (error) =>
    error.status === 1 && /PromiseWithResolvers.*18\..*requires 22\.0\.0/.test(error.stdout),
);
execFileSync(
  process.execPath,
  [esCheckPath, "--checkNode", "18", "./tests/fixtures/es2020.js"],
  cliOptions,
);
const nodeArgs = [esCheckPath, "--checkNode", "22", "./tests/fixtures/es15.js"];
const nodeOutput = execFileSync(process.execPath, nodeArgs, cliOptions);
assert.match(nodeOutput, /Node\.js 22\.\d+\.\d+/);
assert.doesNotMatch(nodeOutput, /ES5 compatible/);
assert.strictEqual(execFileSync(process.execPath, nodeArgs.concat("--silent"), cliOptions), "");
assert.throws(
  () =>
    execFileSync(
      process.execPath,
      [esCheckPath, "--checkNode=22", "./tests/fixtures/es16.js"],
      cliOptions,
    ),
  (error) => error.status === 1 && /RegExpEscape.*requires 24\.0\.0/.test(error.stdout),
);
for (const args of [
  ["--checkNode"],
  ["--checkNode", "./tests/fixtures/es5.js"],
  ["--checkNode", "foo", "./tests/fixtures/es5.js"],
]) {
  assert.throws(
    () => execFileSync(process.execPath, [esCheckPath].concat(args), cliOptions),
    (error) => error.status === 1 && error.stderr.includes("checkNode"),
  );
}

const featureFile = path.join(__dirname, "temp-feature-config.js");
const featureConfig = path.join(__dirname, "temp-feature-config.json");
const browserConfig = path.join(__dirname, ".browserslistrc-test");
assert.strictEqual(fs.existsSync(featureFile), false);
assert.strictEqual(fs.existsSync(featureConfig), false);
assert.strictEqual(fs.existsSync(browserConfig), false);
const missingIgnoreFile = [
  esCheckPath,
  "es5",
  "./tests/fixtures/es5.js",
  "--ignore-file",
  featureConfig,
];
assert.throws(
  () => execFileSync(process.execPath, missingIgnoreFile, cliOptions),
  (error) => {
    const warnings = error.stderr.match(/Warning: Ignore file/g);
    assert.match(error.stderr, /Ignore file not found/);
    assert.strictEqual(warnings?.length, 1);
    return error.status === 1;
  },
);
const configured = [esCheckPath, "--config", featureConfig];
const featureOptions = {
  ecmaVersion: "es2022",
  files: [featureFile],
  module: true,
  checkFeatures: true,
  checkForPolyfills: true,
  ignorePolyfillable: "core-js",
};
try {
  const checkNodeVersion = (version, file = featureFile) =>
    execFileSync(process.execPath, [esCheckPath, "--checkNode", version, file], cliOptions);
  fs.writeFileSync(featureFile, "var count = 1_000;");
  assert.throws(
    () => checkNodeVersion("10.24.1"),
    (error) => error.status === 1 && /NumericSeparators.*requires 12\.5\.0/.test(error.stdout),
  );
  assert.match(checkNodeVersion("12.5.0"), /Node\.js 12\.5\.0/);

  const namedCapture = "./tests/fixtures/regexp-named-capture.js";
  for (const version of ["0.2.0", "0.10.48", "8.17.0"]) {
    assert.throws(
      () => checkNodeVersion(version, namedCapture),
      (error) =>
        error.status === 1 && /RegExpNamedCaptureGroups.*requires 10\.0\.0/.test(error.stdout),
    );
  }
  assert.match(checkNodeVersion("10.0.0", namedCapture), /Node\.js 10\.0\.0/);

  const guarded = 'if (typeof Promise.withResolvers === "function") Promise.withResolvers();';
  fs.writeFileSync(featureFile, guarded);
  const node18 = [esCheckPath, "--checkNode", "18", featureFile];
  assert.throws(
    () => execFileSync(process.execPath, node18, cliOptions),
    (error) => error.status === 1 && /PromiseWithResolvers.*requires 22\.0\.0/.test(error.stdout),
  );
  execFileSync(process.execPath, node18.concat("--ignore=PromiseWithResolvers"), cliOptions);
  const es2022 = [esCheckPath, "es2022", featureFile, "--checkFeatures"];
  assert.throws(
    () => execFileSync(process.execPath, es2022, cliOptions),
    (error) => error.status === 1 && /PromiseWithResolvers/.test(error.stdout),
  );
  fs.writeFileSync(featureFile, "typeof Promise.withResolvers;");
  execFileSync(process.execPath, es2022, cliOptions);
  execFileSync(process.execPath, node18, cliOptions);

  const nodeConfig = { checkNode: "20.9.0", files: [featureFile], module: true };
  fs.writeFileSync(featureConfig, JSON.stringify(nodeConfig));
  fs.writeFileSync(featureFile, 'import "x" with {type: "json"};');
  assert.throws(
    () => execFileSync(process.execPath, configured, cliOptions),
    (error) => error.status === 1 && /ImportAttributes.*requires 20\.10\.0/.test(error.stdout),
  );
  const override = configured.concat("--checkNode", "20.10.0");
  assert.match(execFileSync(process.execPath, override, cliOptions), /Node\.js 20\.10\.0/);

  const base = { files: [bundle], browserslistQuery: "chrome 119" };
  fs.writeFileSync(featureConfig, JSON.stringify(base));
  fs.writeFileSync(browserConfig, "chrome 118");
  const targets = configured.concat("--checkNode", "22", "--checkBrowser", "--checkFeatures");
  const fromPath = targets.concat("--browserslistPath", browserConfig);
  const fromQuery = targets.concat("--browserslistQuery=chrome 118");
  for (const older of [fromQuery, fromQuery.concat(bundle), fromPath, fromPath.concat(bundle)]) {
    assert.throws(
      () => execFileSync(process.execPath, older, cliOptions),
      (error) =>
        error.status === 1 && /PromiseWithResolvers.*chrome 118 requires 119/.test(error.stdout),
    );
  }
  for (const args of [fromPath, fromPath.concat(bundle)]) {
    const supported = args.concat("--browserslistQuery=chrome 119");
    assert.match(execFileSync(process.execPath, supported, cliOptions), /and Node\.js 22\./);
  }

  const es5 = {
    files: [bundle],
    ecmaVersion: "es5",
    checkBrowser: true,
    browserslistQuery: "chrome 119",
  };
  fs.writeFileSync(featureConfig, JSON.stringify(es5));
  const noBrowser = configured.concat(
    "--checkNode",
    "22",
    "--checkBrowser=false",
    "--checkFeatures",
  );
  for (const args of [noBrowser, noBrowser.concat(bundle)]) {
    assert.throws(
      () => execFileSync(process.execPath, args, cliOptions),
      (error) => error.status === 1 && /higher ES version than 5/.test(error.stdout),
    );
  }

  const ignore = ["PromiseWithResolvers", "ObjectGroupBy", "MapGroupBy"];
  fs.writeFileSync(featureConfig, JSON.stringify({ files: [bundle], ignore }));
  const node20 = configured.concat("--checkNode", "20");
  for (const args of [node20, node20.concat(bundle)]) {
    execFileSync(process.execPath, args, cliOptions);
    const narrowed = args.concat("--ignore=ObjectGroupBy,MapGroupBy");
    assert.throws(
      () => execFileSync(process.execPath, narrowed, cliOptions),
      (error) => error.status === 1 && /PromiseWithResolvers.*requires 22\.0\.0/.test(error.stdout),
    );
    execFileSync(process.execPath, narrowed.concat("--allowList=PromiseWithResolvers"), cliOptions);
  }

  fs.writeFileSync(featureConfig, JSON.stringify(featureOptions));
  fs.writeFileSync(featureFile, "export const read = () => Array.fromAsync(items);");
  for (const args of [configured, configured.concat("es2022", featureFile)]) {
    execFileSync(process.execPath, args, cliOptions);
    const flags = args.concat("--ignorePolyfillable=false");
    assert.throws(
      () => execFileSync(process.execPath, flags, cliOptions),
      (error) => `${error.stdout}${error.stderr}`.includes("ArrayFromAsync"),
    );
    execFileSync(process.execPath, flags.concat("--checkFeatures=false"), cliOptions);
  }

  fs.writeFileSync(
    featureFile,
    "if (!Object.groupBy) Object.groupBy = function () {}; Object.groupBy(items, key);",
  );
  const flags = configured.concat("es2022", featureFile, "--ignorePolyfillable=false");
  execFileSync(process.execPath, flags, cliOptions);
  assert.throws(
    () => execFileSync(process.execPath, flags.concat("--checkForPolyfills=false"), cliOptions),
    (error) => `${error.stdout}${error.stderr}`.includes("ObjectGroupBy"),
  );
} finally {
  if (fs.existsSync(browserConfig)) fs.unlinkSync(browserConfig);
  if (fs.existsSync(featureFile)) fs.unlinkSync(featureFile);
  if (fs.existsSync(featureConfig)) fs.unlinkSync(featureConfig);
}

// Test 1: Check ES5 file passes
log.info("Test 1: ES5 file should pass ES5 check");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es5.js"], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 1 passed\n");
} catch (error) {
  log.error("[FAIL] Test 1 failed");
  process.exit(1);
}

// Test 2: Check ES6 file fails ES5 check
log.info("Test 2: ES6 file should fail ES5 check");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es6.js"], {
    encoding: "utf8",
  });
  log.error("[FAIL] Test 2 failed - should have thrown an error");
  process.exit(1);
} catch (error) {
  log.info("[PASS] Test 2 passed (expected failure)\n");
}

// Test 3: Check with --module flag
log.info("Test 3: Module syntax with --module flag");
try {
  execFileSync("node", [esCheckPath, "es6", "./tests/fixtures/modules/es6-module.js", "--module"], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 3 passed\n");
} catch (error) {
  log.error("[FAIL] Test 3 failed");
  process.exit(1);
}

// Test 4: Check with --allowHashBang flag (ES6 since file uses const)
log.info("Test 4: Hash bang file with --allowHashBang flag");
try {
  execFileSync(
    "node",
    [esCheckPath, "es6", "./tests/fixtures/scripts/hash-bang.js", "--allowHashBang"],
    { encoding: "utf8" },
  );
  log.info("[PASS] Test 4 passed\n");
} catch (error) {
  log.error("[FAIL] Test 4 failed");
  process.exit(1);
}

// Test 5: Check with --checkFeatures flag
log.info("Test 5: Feature detection with --checkFeatures flag");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es6.js", "--checkFeatures"], {
    encoding: "utf8",
  });
  log.error("[FAIL] Test 5 failed - should have thrown an error");
  process.exit(1);
} catch (error) {
  log.info("[PASS] Test 5 passed (expected failure)\n");
}

log.info(
  "Test 6: Boolean flags before positional args (--module es2022 'pattern' --checkFeatures)",
);
try {
  execFileSync(
    "node",
    [
      esCheckPath,
      "--module",
      "es2022",
      "./tests/fixtures/modules/es6-module.js",
      "--checkFeatures",
    ],
    { encoding: "utf8" },
  );
  log.info("[PASS] Test 6 passed\n");
} catch (error) {
  log.error("[FAIL] Test 6 failed");
  log.error(error.message);
  process.exit(1);
}

// Test 7: Check multiple files with glob pattern
log.info("Test 7: Multiple files with glob pattern");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es5*.js"], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 7 passed\n");
} catch (error) {
  log.error("[FAIL] Test 7 failed");
  process.exit(1);
}

// Test 8: Check with config file
log.info("Test 8: Using config file");
const configPath = path.join(__dirname, "test.escheckrc");
const config = {
  ecmaVersion: "es5",
  files: "./tests/fixtures/es5.js",
  checkFeatures: true,
};
fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

try {
  execFileSync("node", [esCheckPath, "--config", configPath], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 8 passed\n");
} catch (error) {
  log.error("[FAIL] Test 8 failed");
  process.exit(1);
} finally {
  // Clean up
  fs.unlinkSync(configPath);
}

log.info("Test 9: Lightweight mode with --light flag");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es5.js", "--light"], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 9 passed\n");
} catch (error) {
  log.error("[FAIL] Test 9 failed");
  process.exit(1);
}

log.info("Test 10: Lightweight mode should catch ES6 code");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es6.js", "--light"], {
    encoding: "utf8",
  });
  log.error("[FAIL] Test 10 failed - should have thrown an error");
  process.exit(1);
} catch (error) {
  log.info("[PASS] Test 10 passed (expected failure)\n");
}

log.info("Test 11: Default mode without --light flag uses Acorn parser");
try {
  execFileSync("node", [esCheckPath, "es5", "./tests/fixtures/es5.js"], {
    encoding: "utf8",
  });
  log.info("[PASS] Test 11 passed\n");
} catch (error) {
  log.error("[FAIL] Test 11 failed");
  log.error(error.message);
  process.exit(1);
}

log.info("Test 12: --light and default mode produce same results");
try {
  const defaultResult = execFileSync(
    "node",
    [esCheckPath, "es6", "./tests/fixtures/es6.js", "--checkFeatures"],
    { encoding: "utf8" },
  );
  const lightResult = execFileSync(
    "node",
    [esCheckPath, "es6", "./tests/fixtures/es6.js", "--light", "--checkFeatures"],
    { encoding: "utf8" },
  );
  assert.strictEqual(
    defaultResult.includes("passed"),
    lightResult.includes("passed"),
    "Both modes should have same pass/fail result",
  );
  log.info("[PASS] Test 12 passed\n");
} catch (error) {
  log.error("[FAIL] Test 12 failed");
  log.error(error.message);
  process.exit(1);
}

log.info("Test 13: --light with feature detection catches unsupported features");
try {
  execFileSync(
    "node",
    [esCheckPath, "es5", "./tests/fixtures/es6.js", "--light", "--checkFeatures"],
    { encoding: "utf8" },
  );
  log.error("[FAIL] Test 13 failed - should have thrown an error");
  process.exit(1);
} catch (error) {
  const hasFeatureError = error.stderr && error.stderr.includes("ES version matching errors");
  assert.ok(hasFeatureError, "Should report feature detection errors");
  log.info("[PASS] Test 13 passed (expected failure)\n");
}

log.info("Test 14: Superseded features (Array.prototype.group) are detected");
try {
  execFileSync(
    "node",
    [esCheckPath, "es5", "./tests/fixtures/superseded-features.js", "--checkFeatures"],
    { encoding: "utf8" },
  );
  log.error("[FAIL] Test 14 failed - should have detected superseded features");
  process.exit(1);
} catch (error) {
  const stderr = error.stderr || "";
  const hasError = stderr.includes("ES version matching errors");
  assert.ok(hasError, "Should detect superseded Array.prototype.group features");
  log.info("[PASS] Test 14 passed (expected failure)\n");
}

log.info("Test 15: Object spread syntax should pass for Chrome 60 (issue #383)");
const objectSpreadFile = path.join(__dirname, "temp-object-spread.js");
fs.writeFileSync(objectSpreadFile, "function merge(obj) { return { ...obj, added: true }; }");
try {
  execFileSync(
    "node",
    [esCheckPath, "checkBrowser", objectSpreadFile, "--browserslistQuery=chrome 60"],
    { encoding: "utf8" },
  );
  log.info("[PASS] Test 15 passed\n");
} catch (error) {
  log.error("[FAIL] Test 15 failed - Chrome 60 should support object spread");
  log.error(error.message);
  process.exit(1);
} finally {
  fs.unlinkSync(objectSpreadFile);
}

log.info("Test 16: Object spread should fail for Chrome 55 (ES7, before object spread)");
const objectSpreadFile2 = path.join(__dirname, "temp-object-spread2.js");
fs.writeFileSync(objectSpreadFile2, "function merge(obj) { return { ...obj }; }");
try {
  execFileSync(
    "node",
    [esCheckPath, "checkBrowser", objectSpreadFile2, "--browserslistQuery=chrome 55"],
    { encoding: "utf8" },
  );
  log.error("[FAIL] Test 16 failed - Chrome 55 should not support object spread");
  process.exit(1);
} catch (error) {
  log.info("[PASS] Test 16 passed (expected failure)\n");
} finally {
  fs.unlinkSync(objectSpreadFile2);
}

log.info("Test 17: Minimum ES version selection with mixed browsers (issue #382)");
const es6File = path.join(__dirname, "temp-es6-arrow.js");
fs.writeFileSync(es6File, "const fn = () => 42;");
try {
  execFileSync(
    "node",
    [esCheckPath, "checkBrowser", es6File, "--browserslistQuery=chrome 120, chrome 51"],
    { encoding: "utf8" },
  );
  log.info("[PASS] Test 17 passed\n");
} catch (error) {
  log.error("[FAIL] Test 17 failed - ES6 code should pass for chrome 51+ query");
  log.error(error.message);
  process.exit(1);
} finally {
  fs.unlinkSync(es6File);
}

log.info("Test 18: Browser-aware feature check should fail for iOS 15.0 with Object.hasOwn");
const hasOwnFile = path.join(__dirname, "temp-has-own.js");
fs.writeFileSync(hasOwnFile, 'const owned = Object.hasOwn({ a: 1 }, "a");');
try {
  execFileSync(
    "node",
    [
      esCheckPath,
      "checkBrowser",
      hasOwnFile,
      "--checkFeatures",
      "--browserslistQuery=ios_saf 15.0",
    ],
    { encoding: "utf8", stdio: "pipe" },
  );
  log.error("[FAIL] Test 18 failed - iOS 15.0 should not support Object.hasOwn");
  process.exit(1);
} catch (error) {
  const output = `${error.stdout || ""}${error.stderr || ""}`;
  const hasBrowserDetail = output.includes("ObjectHasOwn (safari_ios 15.0 requires 15.4)");
  assert.ok(hasBrowserDetail, "Should report the browser that lacks support");
  log.info("[PASS] Test 18 passed (expected failure)\n");
} finally {
  fs.unlinkSync(hasOwnFile);
}

log.info("Test 19: Browser-aware feature check should pass for iOS 15.4 with Object.hasOwn");
const hasOwnFile2 = path.join(__dirname, "temp-has-own2.js");
fs.writeFileSync(hasOwnFile2, 'const owned = Object.hasOwn({ a: 1 }, "a");');
try {
  execFileSync(
    "node",
    [
      esCheckPath,
      "checkBrowser",
      hasOwnFile2,
      "--checkFeatures",
      "--browserslistQuery=ios_saf 15.4",
    ],
    { encoding: "utf8" },
  );
  log.info("[PASS] Test 19 passed\n");
} catch (error) {
  log.error("[FAIL] Test 19 failed - iOS 15.4 should support Object.hasOwn");
  log.error(error.message);
  process.exit(1);
} finally {
  fs.unlinkSync(hasOwnFile2);
}

log.info("Mobile browser queries should accept ES6 syntax");
["last 1 and_chr version", "last 1 and_ff version", "samsung 24", "op_mob 80"].forEach((query) => {
  execFileSync(
    "node",
    [esCheckPath, "checkBrowser", "./tests/fixtures/es6.js", `--browserslistQuery=${query}`],
    { encoding: "utf8", stdio: "pipe" },
  );
});

log.info("ES2025 syntax should be versioned with feature checking");
[
  ['import "x" with {};', "ImportAttributes"],
  ['import("x", {});', "ImportOptions"],
  ["/(?i:pattern)/;", "RegExpModifiers"],
  ["/(?<x>a)|(?<x>b)/;", "DuplicateNamedCaptureGroups"],
].forEach(([code, feature]) => {
  const file = path.join(__dirname, "temp-es2025-syntax.js");
  fs.writeFileSync(file, code);
  const flags = [file, "--module", "--checkFeatures", "--noCache"];
  try {
    const olderArgs = [esCheckPath, "es2024"].concat(flags);
    assert.throws(
      () => execFileSync("node", olderArgs, { encoding: "utf8", stdio: "pipe" }),
      (error) => `${error.stdout}${error.stderr}`.includes(feature),
    );
    const supportedArgs = [esCheckPath, "es2025"].concat(flags);
    execFileSync("node", supportedArgs, { encoding: "utf8", stdio: "pipe" });
    const ignoredArgs = olderArgs.concat(`--allowList=${feature}`);
    execFileSync("node", ignoredArgs, { encoding: "utf8", stdio: "pipe" });
  } finally {
    fs.unlinkSync(file);
  }
});

log.info("Iterator helpers should respect ES and browser targets");
const iteratorFile = path.join(__dirname, "temp-es2025-iterator.js");
fs.writeFileSync(iteratorFile, "const it = [1].values(); it.map(fn);");
try {
  const flags = [iteratorFile, "--checkFeatures", "--noCache"];
  assert.throws(
    () =>
      execFileSync("node", [esCheckPath, "es2024"].concat(flags), {
        encoding: "utf8",
        stdio: "pipe",
      }),
    (error) => `${error.stdout}${error.stderr}`.includes("IteratorMap"),
  );
  execFileSync("node", [esCheckPath, "es2025"].concat(flags), { encoding: "utf8", stdio: "pipe" });
  const browserArgs = [esCheckPath, "checkBrowser"].concat(flags);
  assert.throws(
    () =>
      execFileSync("node", browserArgs.concat("--browserslistQuery=safari 18.2"), {
        encoding: "utf8",
        stdio: "pipe",
      }),
    (error) => `${error.stdout}${error.stderr}`.includes("IteratorMap (safari 18.2 requires 18.4)"),
  );
  execFileSync("node", browserArgs.concat("--browserslistQuery=safari 18.4"), {
    encoding: "utf8",
    stdio: "pipe",
  });
} finally {
  fs.unlinkSync(iteratorFile);
}

log.info("ES2026 source context and byte methods should require the right target");
[
  ["JSON.parse(text, (k, v, context, raw = context.source) => raw);", "JSONParseSource"],
  ["JSON.parse(text, (k, v, context) => context.source);", "JSONParseSource"],
  ["new Uint8Array(1).toHex();", "Uint8ArrayToHex"],
].forEach(([code, feature]) => {
  const file = path.join(__dirname, "temp-es2026-audit.js");
  fs.writeFileSync(file, code);
  const flags = [file, "--checkFeatures", "--noCache"];
  try {
    assert.throws(
      () =>
        execFileSync("node", [esCheckPath, "es2025"].concat(flags), {
          encoding: "utf8",
          stdio: "pipe",
        }),
      (error) => `${error.stdout}${error.stderr}`.includes(feature),
    );
    execFileSync("node", [esCheckPath, "es2026"].concat(flags), {
      encoding: "utf8",
      stdio: "pipe",
    });
  } finally {
    fs.unlinkSync(file);
  }
});

log.info("Samsung queries should respect syntax boundaries");
[
  ["async function f() {}", "5", "6.2-6.4"],
  ["const copy = {...source};", "7.2-7.4", "8.2"],
  ["try {} catch {}", "8.2", "9.2"],
].forEach(([code, before, supported], index) => {
  const file = path.join(__dirname, `temp-samsung-syntax-${index}.js`);
  fs.writeFileSync(file, code);
  const args = [esCheckPath, "checkBrowser", file];
  const rejectedArgs = args.concat(`--browserslistQuery=samsung ${before}`);
  const acceptedArgs = args.concat(`--browserslistQuery=samsung ${supported}`);
  const options = { encoding: "utf8", stdio: "pipe" };
  try {
    assert.throws(() => execFileSync("node", rejectedArgs, options));
    execFileSync("node", acceptedArgs, options);
  } finally {
    fs.unlinkSync(file);
  }
});

log.info("ES2027 aliases, syntax and browser feature boundaries");
const es2027File = path.join(__dirname, "temp-es2027-audit.js");
assert.equal(fs.existsSync(es2027File), false);
const es2027Options = { encoding: "utf8", stdio: "pipe" };
try {
  fs.writeFileSync(es2027File, "{ using resource = acquire(); }");
  ["es2027", "es18", "2027", "18"].forEach((version) => {
    execFileSync("node", [esCheckPath, version, es2027File, "--noCache"], es2027Options);
  });
  [[], ["--checkFeatures"], ["--checkFeatures", "--ignorePolyfillable=core-js"]].forEach(
    (flags) => {
      const args = [esCheckPath, "es2026", es2027File, "--noCache"].concat(flags);
      assert.throws(
        () => execFileSync("node", args, es2027Options),
        (error) => `${error.stdout}${error.stderr}`.includes("UsingDeclarations"),
      );
    },
  );
  fs.writeFileSync(es2027File, "await using resource = acquire();");
  execFileSync("node", [esCheckPath, "es2027", es2027File, "--module", "--noCache"], es2027Options);
  assert.throws(
    () =>
      execFileSync(
        "node",
        [esCheckPath, "es2026", es2027File, "--module", "--noCache"],
        es2027Options,
      ),
    (error) => `${error.stdout}${error.stderr}`.includes("AwaitUsingDeclarations"),
  );
  fs.writeFileSync(es2027File, "Temporal.Now.instant(); Iterator.zip([[1]]).chunks(1).join(',');");
  execFileSync(
    "node",
    [esCheckPath, "es2027", es2027File, "--checkFeatures", "--noCache"],
    es2027Options,
  );
  assert.throws(
    () =>
      execFileSync(
        "node",
        [esCheckPath, "es2026", es2027File, "--checkFeatures", "--noCache"],
        es2027Options,
      ),
    (error) => `${error.stdout}${error.stderr}`.includes("Temporal"),
  );
  fs.writeFileSync(es2027File, "Atomics.pause();");
  const browserArgs = [esCheckPath, "checkBrowser", es2027File, "--checkFeatures", "--noCache"];
  execFileSync("node", browserArgs.concat("--browserslistQuery=safari 18.4"), es2027Options);
  assert.throws(
    () =>
      execFileSync("node", browserArgs.concat("--browserslistQuery=safari 18.3"), es2027Options),
    (error) => `${error.stdout}${error.stderr}`.includes("AtomicsPause"),
  );
  fs.writeFileSync(es2027File, "{ using resource = acquire(); }");
  const syntaxArgs = [esCheckPath, "checkBrowser", es2027File, "--noCache"];
  execFileSync("node", syntaxArgs.concat("--browserslistQuery=chrome 150"), es2027Options);
  assert.throws(
    () => execFileSync("node", syntaxArgs.concat("--browserslistQuery=safari 26"), es2027Options),
    (error) => `${error.stdout}${error.stderr}`.includes("UsingDeclarations"),
  );
} finally {
  fs.unlinkSync(es2027File);
}

log.info("[PASS] All CLI tests passed!");
