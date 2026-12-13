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
[
  [["--help"], /--checkGuards[^\n]*requires --checkFeatures/],
  [["completion"], /--checkGuards/],
  [["completion", "zsh"], /--checkGuards/],
].forEach(([args, pattern]) => {
  const output = execFileSync(process.execPath, [esCheckPath].concat(args), cliOptions);
  assert.match(output, pattern);
});

const guardsFile = path.join(__dirname, "checkGuardsFixture.js");
const guardsConfig = path.join(__dirname, "checkGuardsConfig.json");
const guardedDecoder = `(() => {
  function decode(text) { return Uint8Array.fromBase64(text); }
  const native = typeof Uint8Array.fromBase64 === "function";
  return native ? decode : fallback;
})();`;
assert.strictEqual(fs.existsSync(guardsFile), false);
assert.strictEqual(fs.existsSync(guardsConfig), false);
fs.writeFileSync(guardsFile, guardedDecoder);
try {
  const config = { ecmaVersion: "es2022", files: [guardsFile], checkFeatures: true, cache: false };
  const featureFlags = ["es2022", guardsFile, "--checkFeatures", "--noCache"];
  const configuredFlags = ["es2022", guardsFile, "--config", guardsConfig, "--noCache"];
  [
    [featureFlags.concat("--checkGuards"), true, true],
    [featureFlags.concat("--checkGuards=true"), true, true],
    [["--checkGuards"].concat(featureFlags), true, true],
    [["--config", guardsConfig], true, true],
    [configuredFlags.concat("--checkGuards=false", "--checkFeatures"), true, false],
    [configuredFlags.concat("--checkGuards=false"), true, false],
    [configuredFlags, false, false],
    [configuredFlags.concat("--checkFeatures=false"), false, true],
    [["--config", guardsConfig, "--checkFeatures=false"], false, true],
    [["--config", guardsConfig, "--checkGuards=false"], true, false],
    [featureFlags.concat("--checkGuards=false"), true, false],
    [["--config", guardsConfig], false, false],
    [["es2022", guardsFile, "--checkGuards", "--noCache"], true, true],
  ].forEach(([args, checkGuards, success]) => {
    const configured = Object.assign({}, config, { checkGuards });
    fs.writeFileSync(guardsConfig, JSON.stringify(configured));
    const invoke = () => execFileSync(process.execPath, [esCheckPath].concat(args), cliOptions);
    if (success) {
      invoke();
      return;
    }
    assert.throws(invoke, (error) =>
      `${error.stdout}${error.stderr}`.includes("Uint8ArrayFromBase64"),
    );
  });
  const moduleConfig = {
    ...config,
    module: true,
    checkGuards: true,
    checkForPolyfills: true,
    ignorePolyfillable: "core-js",
  };
  fs.writeFileSync(guardsConfig, JSON.stringify(moduleConfig));
  const moduleSource = `
    function decode(text) { return Uint8Array.fromBase64(text); }
    export const read = typeof Uint8Array.fromBase64 === "function" ? decode : fallback;
    Array.fromAsync(items);
  `;
  fs.writeFileSync(guardsFile, moduleSource);
  execFileSync(process.execPath, [esCheckPath, ...configuredFlags], cliOptions);
  [configuredFlags, ["--config", guardsConfig]].forEach((args) => {
    const flags = [esCheckPath, ...args, "--ignorePolyfillable=false"];
    assert.throws(
      () => execFileSync(process.execPath, flags, cliOptions),
      (error) => `${error.stdout}${error.stderr}`.includes("ArrayFromAsync"),
    );
  });
  const polyfilled = `
    if (!Object.groupBy) Object.groupBy = function () {};
    Object.groupBy(items, key);
  `;
  fs.writeFileSync(guardsFile, polyfilled);
  const polyfillFlags = [esCheckPath, ...configuredFlags, "--ignorePolyfillable=false"];
  execFileSync(process.execPath, polyfillFlags, cliOptions);
  assert.throws(
    () =>
      execFileSync(process.execPath, [...polyfillFlags, "--checkForPolyfills=false"], cliOptions),
    (error) => `${error.stdout}${error.stderr}`.includes("ObjectGroupBy"),
  );
  fs.writeFileSync(guardsConfig, JSON.stringify({ ...config, checkFeatures: false }));
  fs.writeFileSync(guardsFile, 'Uint8Array.fromBase64("ungated");');
  const explicit = [esCheckPath, "--config", guardsConfig, "--checkFeatures", "--checkGuards"];
  assert.throws(
    () => execFileSync(process.execPath, explicit, cliOptions),
    (error) => `${error.stdout}${error.stderr}`.includes("Uint8ArrayFromBase64"),
  );
} finally {
  fs.unlinkSync(guardsFile);
  if (fs.existsSync(guardsConfig)) fs.unlinkSync(guardsConfig);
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
