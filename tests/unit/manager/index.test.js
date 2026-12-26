const { describe, it, test, mock, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { createMockLogger } = require("../../helpers");
const {
  runChecks,
  processConfig,
  parseFilePatterns,
  validateConfig,
  findFiles,
  determineEcmaVersion,
  filterIgnoredFiles,
  parseIgnoreList,
  createFileProcessor,
  getESVersionFromBrowserslist,
  getESVersionForBrowser,
  getNodeTarget,
  getTargetBrowsers,
  determineInvocationType,
  handleESVersionError,
} = require("../../../lib/manager");

describe("Manager", () => {
  it("parseFilePatterns() should return empty array for undefined", () => {
    const result = parseFilePatterns(undefined);
    assert.deepStrictEqual(result, []);
  });

  it("parseFilePatterns() should return empty array for null", () => {
    const result = parseFilePatterns(null);
    assert.deepStrictEqual(result, []);
  });

  it("parseFilePatterns() should parse string as comma-separated", () => {
    const result = parseFilePatterns("file1.js,file2.js,file3.js");
    assert.deepStrictEqual(result, ["file1.js", "file2.js", "file3.js"]);
  });

  it("parseFilePatterns() should trim whitespace from string patterns", () => {
    const result = parseFilePatterns(" file1.js , file2.js ");
    assert.deepStrictEqual(result, ["file1.js", "file2.js"]);
  });

  it("parseFilePatterns() should filter empty strings", () => {
    const result = parseFilePatterns("file1.js,,file2.js,");
    assert.deepStrictEqual(result, ["file1.js", "file2.js"]);
  });

  it("parseFilePatterns() should handle array input", () => {
    const result = parseFilePatterns(["file1.js", "file2.js"]);
    assert.deepStrictEqual(result, ["file1.js", "file2.js"]);
  });

  it("parseFilePatterns() should trim array items and filter empty", () => {
    const result = parseFilePatterns([" file1.js ", "", "file2.js"]);
    assert.deepStrictEqual(result, ["file1.js", "file2.js"]);
  });

  it("parseFilePatterns() should handle non-string/non-array input", () => {
    const result = parseFilePatterns(123);
    assert.deepStrictEqual(result, []);
  });

  it("validateConfig() should return valid when ecmaVersion is provided", () => {
    const config = { ecmaVersion: "es6" };
    const options = { logger: null, isNodeAPI: true, allErrors: [] };

    const result = validateConfig(config, options);

    assert.strictEqual(result.isValid, true);
  });

  it("validateConfig() should return valid when checkBrowser is true", () => {
    const config = { checkBrowser: true };
    const options = { logger: null, isNodeAPI: true, allErrors: [] };

    const result = validateConfig(config, options);

    assert.strictEqual(result.isValid, true);
  });

  it("validateConfig() should return invalid when both ecmaVersion and checkBrowser are missing", () => {
    const config = {};
    const allErrors = [];
    const options = { logger: null, isNodeAPI: true, allErrors };

    const result = validateConfig(config, options);

    assert.strictEqual(result.isValid, false);
    assert.strictEqual(allErrors.length, 1);
    assert.match(allErrors[0].err.message, /No ecmaScript version/);
    assert.strictEqual(allErrors[0].file, "config");
  });

  it("validateConfig() should log error when logger is provided", () => {
    const config = {};
    const errors = [];
    const logger = {
      error: (msg) => errors.push(msg),
    };
    const options = { logger, isNodeAPI: true, allErrors: [] };

    validateConfig(config, options);

    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /No ecmaScript version/);
  });

  it("findFiles() should find files matching glob pattern", () => {
    const patterns = ["./tests/fixtures/es5.js"];
    const options = {
      globOpts: {},
      looseGlobMatching: false,
      logger: null,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = findFiles(patterns, options);

    assert.strictEqual(result.hasError, false);
    assert.strictEqual(result.files.length, 1);
    assert.match(result.files[0], /es5\.js$/);
  });

  it("findFiles() should find multiple files with wildcard pattern", () => {
    const patterns = ["./tests/fixtures/es5*.js"];
    const options = {
      globOpts: {},
      looseGlobMatching: false,
      logger: null,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = findFiles(patterns, options);

    assert.strictEqual(result.hasError, false);
    assert.ok(result.files.length >= 2);
  });

  it("findFiles() should handle no patterns with looseGlobMatching", () => {
    const patterns = [];
    const warnings = [];
    const logger = {
      warn: (msg) => warnings.push(msg),
    };
    const options = {
      globOpts: {},
      looseGlobMatching: true,
      logger,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = findFiles(patterns, options);

    assert.strictEqual(result.hasError, false);
    assert.deepStrictEqual(result.files, []);
    assert.strictEqual(warnings.length, 1);
  });

  it("findFiles() should error when no patterns and no looseGlobMatching", () => {
    const patterns = [];
    const allErrors = [];
    const options = {
      globOpts: {},
      looseGlobMatching: false,
      logger: null,
      isNodeAPI: true,
      allErrors,
    };

    const result = findFiles(patterns, options);

    assert.strictEqual(result.hasError, true);
    assert.deepStrictEqual(result.files, []);
    assert.strictEqual(allErrors.length, 1);
    assert.match(allErrors[0].err.message, /No file patterns/);
  });

  it("findFiles() should add error when pattern finds no files without looseGlobMatching", () => {
    const patterns = ["./nonexistent/**/*.js"];
    const allErrors = [];
    const options = {
      globOpts: {},
      looseGlobMatching: false,
      logger: null,
      isNodeAPI: true,
      allErrors,
    };

    findFiles(patterns, options);

    assert.ok(allErrors.length >= 1);
    assert.match(allErrors[0].err.message, /Did not find any files/);
  });

  it("findFiles() should warn when no files found with looseGlobMatching", () => {
    const patterns = ["./nonexistent/**/*.js"];
    const warnings = [];
    const logger = {
      warn: (msg) => warnings.push(msg),
    };
    const options = {
      globOpts: {},
      looseGlobMatching: true,
      logger,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = findFiles(patterns, options);

    assert.strictEqual(result.hasError, false);
    assert.strictEqual(warnings.length, 1);
  });

  it("determineEcmaVersion() should return ecmaVersion from config when valid", () => {
    const config = { ecmaVersion: "es6" };
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.ecmaVersion, "6");
    assert.strictEqual(result.hasError, false);
  });

  it("determineEcmaVersion() should normalize es2015 to version 6", () => {
    const config = { ecmaVersion: "es2015" };
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.ecmaVersion, "6");
    assert.strictEqual(result.hasError, false);
  });

  it("determineEcmaVersion() should handle invalid ecmaVersion", () => {
    const config = { ecmaVersion: "invalid" };
    const allErrors = [];
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors,
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.ecmaVersion, null);
    assert.strictEqual(result.hasError, true);
    assert.strictEqual(allErrors.length, 1);
    assert.match(allErrors[0].err.message, /Invalid ecmaScript version/);
  });

  it("determineEcmaVersion() should use browserslist when checkBrowser is true", () => {
    const config = {
      checkBrowser: true,
      browserslistQuery: "last 2 Chrome versions",
    };
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.hasError, false);
    assert.strictEqual(typeof result.ecmaVersion, "string");
  });

  it("determineEcmaVersion() should log debug message when browserslist succeeds and debug enabled", () => {
    const config = {
      checkBrowser: true,
      browserslistQuery: "last 2 Chrome versions",
    };
    const debugMessages = [];
    const logger = {
      debug: (msg) => debugMessages.push(msg),
    };
    const options = {
      logger,
      isDebug: true,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.hasError, false);
    assert.strictEqual(debugMessages.length, 1);
    assert.match(debugMessages[0], /browserslist/);
    assert.match(debugMessages[0], /target browsers: chrome \d+/);
  });

  it("determineEcmaVersion() should resolve target browsers when checkBrowser is true", () => {
    const config = {
      checkBrowser: true,
      browserslistQuery: "ios_saf 15.0-15.1, chrome 120",
    };
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.hasError, false);
    assert.deepStrictEqual(result.targetBrowsers, [
      { name: "chrome", version: "120", browserslistName: "chrome" },
      { name: "safari_ios", version: "15.0", browserslistName: "ios_saf" },
    ]);
  });

  it("determineEcmaVersion() should return no target browsers for explicit ES versions", () => {
    const config = { ecmaVersion: "es2022" };
    const options = {
      logger: null,
      isDebug: false,
      isWarn: false,
      isNodeAPI: true,
      allErrors: [],
    };

    const result = determineEcmaVersion(config, options);

    assert.strictEqual(result.hasError, false);
    assert.deepStrictEqual(result.targetBrowsers, []);
  });

  it("filterIgnoredFiles() should return all files when no ignore patterns", () => {
    const files = ["file1.js", "file2.js", "file3.js"];
    const pathsToIgnore = [];
    const globOpts = {};

    const result = filterIgnoredFiles(files, pathsToIgnore, globOpts);

    assert.deepStrictEqual(result, files);
  });

  it("filterIgnoredFiles() should filter out ignored files", (t) => {
    const files = ["src/main.js", "src/test.js", "node_modules/lib.js", "vendor/vendor.js"];
    const pathsToIgnore = ["**/node_modules/**", "**/vendor/**"];
    const cwd = createGlobFixture(t, files);
    const globOpts = { cwd };

    const result = filterIgnoredFiles(files, pathsToIgnore, globOpts);

    assert.deepStrictEqual(result, ["src/main.js", "src/test.js"]);
  });

  it("filterIgnoredFiles() should handle specific file patterns", (t) => {
    const files = ["src/main.js", "src/test.js", "src/config.js"];
    const pathsToIgnore = ["**/test.js"];
    const cwd = createGlobFixture(t, files);
    const globOpts = { cwd };

    const result = filterIgnoredFiles(files, pathsToIgnore, globOpts);

    assert.deepStrictEqual(result, ["src/main.js", "src/config.js"]);
  });

  it("parseIgnoreList() should return empty set when no options provided", () => {
    const result = parseIgnoreList();

    assert.ok(result instanceof Set);
    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should parse ignore option as comma-separated", () => {
    const result = parseIgnoreList({ ignore: "const,let,class" });

    assert.ok(result instanceof Set);
    assert.strictEqual(result.size, 3);
    assert.ok(result.has("const"));
    assert.ok(result.has("let"));
    assert.ok(result.has("class"));
  });

  it("parseIgnoreList() should trim whitespace from ignore features", () => {
    const result = parseIgnoreList({ ignore: " const , let , class " });

    assert.strictEqual(result.size, 3);
    assert.ok(result.has("const"));
    assert.ok(result.has("let"));
  });

  it("parseIgnoreList() should parse allowList option", () => {
    const result = parseIgnoreList({ allowList: "const,let" });

    assert.strictEqual(result.size, 2);
    assert.ok(result.has("const"));
    assert.ok(result.has("let"));
  });

  it("parseIgnoreList() should combine ignore and allowList", () => {
    const result = parseIgnoreList({
      ignore: "const,let",
      allowList: "class,async",
    });

    assert.strictEqual(result.size, 4);
    assert.ok(result.has("const"));
    assert.ok(result.has("let"));
    assert.ok(result.has("class"));
    assert.ok(result.has("async"));
  });
});

const testDir = path.join(__dirname, "test-files-utils");

if (!fs.existsSync(testDir)) {
  fs.mkdirSync(testDir, { recursive: true });
}

function createGlobFixture(t, files) {
  const cwd = fs.mkdtempSync(path.join(testDir, "glob-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  files.forEach((file) => {
    const filePath = path.join(cwd, file);
    const directory = path.dirname(filePath);
    if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(filePath, "");
  });
  return cwd;
}

function cleanupTestDir() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

[
  ["", null],
  [" with {}", "ImportAttributes"],
].forEach(([suffix, feature], index) => {
  test(`feature checking uses transformed TypeScript source (case ${index})`, () => {
    const file = path.join(testDir, `bun-import-${index}.ts`);
    fs.writeFileSync(file, `const n: T = 1; import {value} from "dependency"${suffix};`);
    const source = `const n = 1;\nimport { value } from "dependency"${suffix};\n`;
    global.Bun = {
      Transpiler: class {
        transformSync() {
          return source;
        }
      },
    };
    const config = { checkFeatures: true, typescript: true };
    const acornOpts = { ecmaVersion: 2025, sourceType: "module" };
    const processFile = createFileProcessor(config, {
      acornOpts,
      ignoreList: new Set(),
      ecmaVersion: "15",
    });
    try {
      const result = processFile(file);
      if (feature === null) return assert.strictEqual(result, null);
      assert.deepStrictEqual(result.err.features, [feature]);
    } finally {
      delete global.Bun;
    }
  });
});

test("createFileProcessor returns ES-Check feature error with file and stack", () => {
  const testFile = path.join(testDir, "es6-features.js");
  fs.writeFileSync(testFile, "const x = 1; let y = 2;");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "5",
  });

  const result = processFile(testFile);

  assert.ok(result !== null);
  assert.ok(result.err);
  assert.ok(result.file);
  assert.ok(result.stack);
});

test("createFileProcessor returns null for valid ES version match", () => {
  const testFile = path.join(testDir, "es5-valid.js");
  fs.writeFileSync(testFile, "var x = 1;");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "5",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("parses static initialization blocks when checkFeatures enabled", () => {
  const testFile = path.join(testDir, "static-block.js");
  fs.writeFileSync(testFile, "class App { static { console.log('hi'); } }");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "13",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("parses nullish coalescing assignment when checkFeatures enabled", () => {
  const testFile = path.join(testDir, "nullish-assign.js");
  fs.writeFileSync(testFile, "const x = {}; x.val ??= 'test';");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "12",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("does not flag RegExp constructor as RegExpEscape", () => {
  const testFile = path.join(testDir, "regexp.js");
  fs.writeFileSync(testFile, "function a(v) { return v.replace(RegExp(v, 'g')); }");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "12",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("does not flag basic Error constructor as ErrorCause", () => {
  const testFile = path.join(testDir, "error.js");
  fs.writeFileSync(testFile, "function a() { throw new Error('message'); }");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "12",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("does not flag await in async function as TopLevelAwait", () => {
  const testFile = path.join(testDir, "async-await.js");
  fs.writeFileSync(testFile, "async function a() { await Promise.resolve(); }");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "12",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("does not flag standard in operator as ErgonomicBrandChecks", () => {
  const testFile = path.join(testDir, "in-operator.js");
  fs.writeFileSync(testFile, "function a() { const b = {}; return 'c' in b; }");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "12",
  });

  const result = processFile(testFile);

  assert.strictEqual(result, null);
});

test("returns error when unsupported features detected", () => {
  const testFile = path.join(testDir, "unsupported.js");
  fs.writeFileSync(testFile, "const x = 1; let y = 2; const fn = () => {};");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "5",
  });

  const result = processFile(testFile);

  assert.ok(result !== null);
  assert.ok(result.err.message.includes("Unsupported features"));
  assert.ok(result.file);
  assert.ok(result.stack);
});

test("re-throws non-ES-Check errors from detectFeatures", () => {
  const testFile = path.join(testDir, "rethrow.js");
  fs.writeFileSync(testFile, "var x = 1;");

  const detector = require("../../../lib/detector");
  const originalDetectFeatures = detector.detectFeatures;
  const unexpectedError = new Error("Unexpected internal error");
  detector.detectFeatures = () => {
    throw unexpectedError;
  };

  const managerPath = require.resolve("../../../lib/manager");
  delete require.cache[managerPath];

  const { createFileProcessor: freshProcessor } = require("../../../lib/manager");

  const config = { checkFeatures: true };
  const acornOpts = { ecmaVersion: 2025, sourceType: "script" };
  const processFile = freshProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "5",
  });

  try {
    processFile(testFile);
    assert.fail("Should have thrown");
  } catch (err) {
    assert.strictEqual(err, unexpectedError);
  } finally {
    detector.detectFeatures = originalDetectFeatures;
    delete require.cache[managerPath];
  }
});

test("processes TypeScript files with ES5 syntax", () => {
  const testFile = path.join(testDir, "es5.ts");
  fs.writeFileSync(
    testFile,
    `
function greet(name) {
  return 'Hello ' + name;
}

var person = {
  name: 'John',
  age: 30
};
`,
  );

  const config = { checkFeatures: false };
  const acornOpts = { ecmaVersion: 5, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "5",
  });

  const result = processFile(testFile);
  assert.strictEqual(result, null);
});

test("processes TypeScript files with ES6 syntax", () => {
  const testFile = path.join(testDir, "es6.ts");
  fs.writeFileSync(
    testFile,
    `
const arrow = (name) => 'Hello ' + name;

class Person {
  constructor(name, age) {
    this.name = name;
    this.age = age;
  }
}

const person = new Person('John', 30);
const { name, age } = person;
`,
  );

  const config = { checkFeatures: false };
  const acornOpts = { ecmaVersion: 6, sourceType: "script" };
  const processFile = createFileProcessor(config, {
    acornOpts,
    ignoreList: new Set(),
    logger: null,
    isDebug: false,
    ecmaVersion: "6",
  });

  const result = processFile(testFile);
  assert.strictEqual(result, null);
});

process.on("exit", cleanupTestDir);

describe("Manager commands", () => {
  it("parseFilePatterns() should be exported and functional", () => {
    const result = parseFilePatterns("file1.js,file2.js");
    assert.deepStrictEqual(result, ["file1.js", "file2.js"]);
  });

  it("validateConfig() should validate config with ecmaVersion", () => {
    const config = { ecmaVersion: "es6" };
    const options = { logger: null, isNodeAPI: true, allErrors: [] };

    const result = validateConfig(config, options);

    assert.strictEqual(result.isValid, true);
  });

  it("processConfig() should be exported and functional", async () => {
    const config = {
      ecmaVersion: "es5",
      files: "./tests/fixtures/es5.js",
    };
    const logger = {
      info: () => {},
      debug: () => {},
      warn: () => {},
      error: () => {},
      isLevelEnabled: () => false,
    };

    const result = await processConfig(config, { logger, isNodeAPI: true, allErrors: [] });

    assert.strictEqual(typeof result, "object");
    assert.ok("hasErrors" in result);
  });

  it("reports the ES5 fallback and feature checks in verbose mode", () => {
    const logger = createMockLogger();
    const config = {
      ecmaVersion: "es3",
      files: "./tests/fixtures/es5.js",
      checkFeatures: true,
      ignore: "const",
    };
    const result = runChecks([config], { logger });
    assert.deepStrictEqual(result, { success: true, errors: [] });
    const messages = logger
      .getLogs()
      .map(({ msg }) => msg)
      .join("\n");
    assert.match(messages, /es3 .*Treating as ES5/);
    assert.match(messages, /ignoring features/);
    assert.match(messages, /Features found in .*es5\.js/);
  });

  it("reports invalid batch sizes as configuration errors", () => {
    const files = ["tests/fixtures/es5.js"];
    const invalid = [true, false, null, "", " ", "2x", -1, 1.5, NaN, Infinity, 2 ** 53, [1]];
    for (const batchSize of invalid) {
      const result = runChecks([{ ecmaVersion: "es5", files, batchSize }]);
      assert.strictEqual(result.success, false, String(batchSize));
      assert.strictEqual(result.errors[0].file, "config");
      assert.match(result.errors[0].err.message, /--batchSize/);
    }
  });

  it("checks every file for unlimited and positive batch sizes", () => {
    const files = ["tests/fixtures/es5.js", "tests/fixtures/es14.js"];
    for (const batchSize of [0, "0", 1, "1"]) {
      const result = runChecks([{ checkNode: 18, files, batchSize }]);
      assert.strictEqual(result.success, false);
      assert.strictEqual(result.errors[0].file, files[1]);
      assert.match(result.errors[0].err.message, /ArrayToReversed/);
    }
  });

  it("identifies browser target errors separately from JavaScript errors", () => {
    const config = {
      checkBrowser: true,
      browserslistQuery: "chrome 119",
      browserslistEnv: 42,
      files: "./tests/fixtures/es5.js",
    };
    const result = runChecks([config]);
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.errors[0].file, "browserslist");
    assert.match(result.errors[0].err.message, /Error determining ES version from browserslist/);
  });

  it("checks using declarations against browser support even without --checkFeatures", () => {
    const file = path.join(testDir, "using.js");
    fs.writeFileSync(file, "{ using resource = acquire(); }");
    const config = { checkBrowser: true, files: [file] };
    const chrome = runChecks([{ ...config, browserslistQuery: "chrome 150" }]);
    const safari = runChecks([{ ...config, browserslistQuery: "safari 26" }]);
    const edition = runChecks([{ ecmaVersion: "es2026", files: [file] }]);
    assert.strictEqual(chrome.success, true);
    for (const result of [safari, edition]) {
      assert.strictEqual(result.success, false);
      assert.match(result.errors[0].err.message, /UsingDeclarations.*Requires ES2027/);
    }
  });
});

describe("Node.js targets", () => {
  it("uses the Browserslist release for a partial version", () => {
    for (const version of [22, "20.10"]) {
      const [target] = getTargetBrowsers({ browserslistQuery: `node ${version}` });
      assert.strictEqual(target.name, "nodejs");
      assert.deepStrictEqual(getNodeTarget(version), target);
    }
  });

  it("preserves explicit patch versions on known release lines", () => {
    assert.deepStrictEqual(getNodeTarget("18.20.8"), {
      name: "nodejs",
      version: "18.20.8",
      browserslistName: "node",
    });
    assert.strictEqual(getNodeTarget("18.999.0"), null);
  });
});

before(() => {
  fs.writeFileSync(
    path.join(__dirname, ".browserslistrc-modern"),
    "last 2 Chrome versions\nlast 2 Firefox versions",
  );

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-legacy"), "IE 11");

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-mixed"), "last 2 Chrome versions\nIE 11");

  fs.writeFileSync(
    path.join(__dirname, ".browserslistrc-env"),
    "[modern]\nlast 2 Chrome versions\nlast 2 Firefox versions\n\n[legacy]\nIE 11",
  );

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-old-edge"), "Edge 18");
});

after(() => {
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-modern"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-legacy"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-mixed"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-env"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-old-edge"));
});

describe("getESVersionFromBrowserslist", () => {
  it("uses the resolved browsers even when a path or environment contains legacy", () => {
    const browserslistQuery = "chrome 120";
    const expected = getESVersionFromBrowserslist({ browserslistQuery });
    assert.ok(expected > 5);
    const browserslistPath = path.join(__dirname, ".browserslistrc-legacy");
    const options = [{ browserslistEnv: "not-legacy" }, { browserslistPath }];
    for (const config of options) {
      assert.equal(getESVersionFromBrowserslist({ ...config, browserslistQuery }), expected);
    }
  });

  it("should determine ES6+ for modern browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-modern"),
    });
    assert(esVersion >= 6, "ES version should be 6 or higher for modern browsers");
  });

  it("should determine ES5 for legacy browsers (IE)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-legacy"),
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 for IE 11");
  });

  it("should determine ES5 for mixed browser support (lowest common denominator)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-mixed"),
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 when IE 11 is included");
  });

  it("should respect the browserslist environment", () => {
    const modernEsVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "modern",
    });
    assert(modernEsVersion >= 6, "ES version should be 6 or higher for modern environment");

    const legacyEsVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "legacy",
    });
    assert.strictEqual(legacyEsVersion, 5, "ES version should be 5 for legacy environment");
  });

  it("should default to ES5 if no browserslist config is found", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, "non-existent-file"),
    });
    assert.strictEqual(esVersion, 5, "ES version should default to 5 if no config is found");
  });

  it("should determine ES12+ for Safari 14+", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "Safari >= 14",
    });
    assert(esVersion >= 12, "ES version should be 12 or higher for Safari 14+");
  });

  it("should determine correct ES version for modern Chrome versions", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "Chrome >= 100",
    });
    assert(esVersion >= 11, "ES version should be 11 or higher for Chrome >= 100");
  });

  it("should determine ES14 for Chrome 111", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 111",
    });
    assert.strictEqual(esVersion, 14, "ES version should be 14 for Chrome 111");
  });

  it("should return ES5 if browserslist throws an error", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "invalid query",
    });
    assert.strictEqual(esVersion, 5, "ES version should default to 5 on error");
  });

  it("should return ES5 for a query that matches no browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "> 99.99%",
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 for no matching browsers");
  });

  it("should return minimum ES version when browsers have different support levels (issue #382)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100, chrome 51",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Should return ES6 (minimum) when mixing modern Firefox with older Chrome",
    );
  });

  it("should filter out unknown browsers and use minimum of known browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 100, chrome 60",
    });
    assert.strictEqual(
      esVersion,
      9,
      "Should return ES9 as the minimum between Chrome 100 (ES14) and Chrome 60 (ES9)",
    );
  });

  it("should return ES5 when only unknown browsers are specified", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "kaios 2.5",
    });
    assert.strictEqual(esVersion, 5, "Should return ES5 when no known browsers are in the query");
  });

  it("should return correct version for single browser query", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 97",
    });
    assert.strictEqual(esVersion, 14, "Single browser Chrome 97 should return ES14");
  });

  it("should return same version when all browsers have same ES level", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 97, firefox 104, edge 97",
    });
    assert.strictEqual(esVersion, 14, "All ES14 browsers should return ES14");
  });

  it("should handle three browsers with different ES versions and return minimum", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 117, firefox 52, safari 14",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Firefox 52 (ES6) should be the minimum among Chrome 117 (ES15), Firefox 52 (ES6), Safari 14 (ES12)",
    );
  });

  it("should return ES6 for chrome 6, firefox 100 (exact issue #382 case)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100, chrome 6",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Should return ES6 (from Chrome 6) even when Firefox 100 supports ES13",
    );
  });

  it("should return ES6 for chrome 6 alone", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 6",
    });
    assert.strictEqual(esVersion, 6, "Chrome 6 should return ES6 (fallback for very old Chrome)");
  });

  it("should return ES13 for firefox 100 alone", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100",
    });
    assert.strictEqual(esVersion, 13, "Firefox 100 should return ES13");
  });

  it("should always choose minimum when mixing old and new versions", () => {
    const testCases = [
      {
        query: "chrome 51, firefox 119",
        expected: 6,
        description: "Chrome 51 (ES6) vs Firefox 119 (ES15)",
      },
      {
        query: "safari 10, chrome 136",
        expected: 6,
        description: "Safari 10 (ES6) vs Chrome 136 (ES16)",
      },
      {
        query: "edge 80, firefox 90, chrome 80",
        expected: 11,
        description: "Edge 80 (ES11) vs Firefox 90 (ES13) vs Chrome 80 (ES11)",
      },
    ];

    testCases.forEach(({ query, expected, description }) => {
      const esVersion = getESVersionFromBrowserslist({
        browserslistQuery: query,
      });
      assert.strictEqual(esVersion, expected, `${description} should return ES${expected}`);
    });
  });
});

describe("getESVersionForBrowser", () => {
  it("should return default ES5 for an unknown browser", () => {
    assert.strictEqual(getESVersionForBrowser("nonexistentbrowser", "1.0"), 5);
  });

  it("should return default ES5 for a known browser with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("safari", "9"), 5);
  });

  it("should return ES6 for Chrome with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("chrome", "40"), 6);
  });

  it("should return ES6 for Firefox with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("firefox", "40"), 6);
  });

  it("should return ES14 for Chrome 111", () => {
    assert.strictEqual(getESVersionForBrowser("chrome", "111"), 14);
  });

  it("should return ES15 for Chrome 120", () => {
    const esVersion = getESVersionForBrowser("chrome", "120");
    assert.strictEqual(esVersion, 15, "Chrome 120 should map to ES15");
  });

  it("should return ES9 for Chrome 60 to support object spread (issue #383)", () => {
    const esVersion = getESVersionForBrowser("chrome", "60");
    assert.strictEqual(esVersion, 9, "Chrome 60 should map to ES9 to support object spread syntax");
  });

  it("should return ES8 for Chrome 58", () => {
    const esVersion = getESVersionForBrowser("chrome", "58");
    assert.strictEqual(esVersion, 8, "Chrome 58 should map to ES8");
  });

  it("should return ES6 for ios_saf 9.x versions", () => {
    assert.strictEqual(getESVersionForBrowser("ios_saf", "9.0-9.2"), 6);
    assert.strictEqual(getESVersionForBrowser("ios_saf", "9.3"), 6);
  });

  it("should select syntax targets for mobile browser release numbers", () => {
    const cases = [
      ["and_chr", "55", 7],
      ["and_chr", "60", 9],
      ["and_ff", "100", 13],
      ["and_ff", "104", 14],
      ["samsung", "4", 5],
      ["samsung", "5", 6],
      ["samsung", "6", 8],
      ["samsung", "6.2-6.4", 8],
      ["samsung", "8", 8],
      ["samsung", "8.2", 9],
      ["samsung", "9.2", 10],
      ["samsung", "23", 14],
      ["samsung", "24", 15],
      ["op_mob", "12.1", 5],
      ["op_mob", "43", 8],
      ["op_mob", "44", 9],
      ["op_mob", "80", 15],
    ];

    cases.forEach(([browser, version, expected]) => {
      assert.strictEqual(getESVersionForBrowser(browser, version), expected);
    });
  });
});

describe("getESVersionFromBrowserslist - mobile", () => {
  it("should recognize mobile-only queries", () => {
    ["last 1 and_chr version", "last 1 and_ff version", "samsung 24", "op_mob 80"].forEach(
      (browserslistQuery) => {
        const esVersion = getESVersionFromBrowserslist({ browserslistQuery });
        assert.ok(esVersion >= 6, `${browserslistQuery} should support ES6 syntax`);
      },
    );
  });

  it("should include mobile targets when choosing the lowest ES version", () => {
    const cases = [
      ["chrome 136, samsung 5", 6],
      ["chrome 136, op_mob 80", 15],
      ["samsung 24, ios_saf 15.4", 14],
      ["samsung 24, ie 11", 5],
      ["samsung 24, kaios 2.5", 15],
    ];

    cases.forEach(([browserslistQuery, expected]) => {
      assert.strictEqual(getESVersionFromBrowserslist({ browserslistQuery }), expected);
    });
  });
});

describe("getESVersionFromBrowserslist - ios", () => {
  it("should return ES6 for ios >= 9 query since iOS Safari 9 supports ES6 object shorthand and arrow functions", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "ios >= 9",
    });
    assert.strictEqual(esVersion, 6, "ios >= 9 should return ES6");
  });
});

describe("getTargetBrowsers", () => {
  it("should map browserslist names to browser-compat-data identifiers", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "ios_saf 15.4, firefox 120, chrome 120",
    });

    assert.deepStrictEqual(browsers, [
      { name: "chrome", version: "120", browserslistName: "chrome" },
      { name: "firefox", version: "120", browserslistName: "firefox" },
      { name: "safari_ios", version: "15.4", browserslistName: "ios_saf" },
    ]);
  });

  it("should map mobile browserslist names to their browser-compat-data identifiers", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "last 1 and_chr version, last 1 and_ff version",
    });
    const names = browsers.map((browser) => browser.name);

    assert.deepStrictEqual(names, ["chrome_android", "firefox_android"]);
  });

  it("should use the lower bound of version ranges", () => {
    const browsers = getTargetBrowsers({ browserslistQuery: "ios_saf 15.0-15.1" });

    assert.deepStrictEqual(browsers, [
      { name: "safari_ios", version: "15.0", browserslistName: "ios_saf" },
    ]);
  });

  it("should skip unknown browsers and unversioned releases", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "op_mini all, safari TP, kaios 3.0-3.1, chrome 120",
    });

    assert.deepStrictEqual(browsers, [
      { name: "chrome", version: "120", browserslistName: "chrome" },
    ]);
  });

  it("should respect browserslist config path and environment", () => {
    const browsers = getTargetBrowsers({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "legacy",
    });

    assert.deepStrictEqual(browsers, [{ name: "ie", version: "11", browserslistName: "ie" }]);
  });

  it("should return an empty list when browserslist fails", () => {
    const browsers = getTargetBrowsers({ browserslistQuery: "not a real query ???" });

    assert.deepStrictEqual(browsers, []);
  });
});

describe("Ignore lists", () => {
  const testDir = path.join(__dirname, "../test-files-cli");

  function cleanupTestDir() {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  }
  beforeEach(() => {
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }
  });

  afterEach(cleanupTestDir);

  it("parseIgnoreList() should return empty set when no options provided", () => {
    const result = parseIgnoreList(null);

    assert(result instanceof Set);
    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should return empty set when empty object provided", () => {
    const result = parseIgnoreList({});

    assert(result instanceof Set);
    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() combines configuration arrays and comma-separated flags", () => {
    const ignore = [" ObjectGroupBy ", "MapGroupBy"];
    const allowList = "PromiseWithResolvers, MapGroupBy";
    const features = parseIgnoreList({ ignore, allowList });
    assert.deepStrictEqual([...features], ["ObjectGroupBy", "MapGroupBy", "PromiseWithResolvers"]);
  });

  it("parseIgnoreList() should parse ignore option with single feature", () => {
    const result = parseIgnoreList({ ignore: "ArrowFunctions" });

    assert.strictEqual(result.size, 1);
    assert(result.has("ArrowFunctions"));
  });

  it("parseIgnoreList() should parse ignore option with multiple features", () => {
    const result = parseIgnoreList({
      ignore: "ArrowFunctions,Classes,TemplateLiterals",
    });

    assert.strictEqual(result.size, 3);
    assert(result.has("ArrowFunctions"));
    assert(result.has("Classes"));
    assert(result.has("TemplateLiterals"));
  });

  it("parseIgnoreList() should trim whitespace from features", () => {
    const result = parseIgnoreList({
      ignore: " ArrowFunctions , Classes , TemplateLiterals ",
    });

    assert.strictEqual(result.size, 3);
    assert(result.has("ArrowFunctions"));
    assert(result.has("Classes"));
    assert(result.has("TemplateLiterals"));
  });

  it("parseIgnoreList() should return empty set when ignore is empty string", () => {
    const result = parseIgnoreList({ ignore: "" });

    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should return empty set when ignore is whitespace only", () => {
    const result = parseIgnoreList({ ignore: "   " });

    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should parse allowList option with features", () => {
    const result = parseIgnoreList({ allowList: "Feature1,Feature2" });

    assert.strictEqual(result.size, 2);
    assert(result.has("Feature1"));
    assert(result.has("Feature2"));
  });

  it("parseIgnoreList() should combine ignore and allowList options", () => {
    const result = parseIgnoreList({
      ignore: "Feature1,Feature2",
      allowList: "Feature3,Feature4",
    });

    assert.strictEqual(result.size, 4);
    assert(result.has("Feature1"));
    assert(result.has("Feature2"));
    assert(result.has("Feature3"));
    assert(result.has("Feature4"));
  });

  it("parseIgnoreList() should read from ignoreFile when provided", () => {
    const ignoreFilePath = path.join(testDir, "ignore.json");
    fs.writeFileSync(
      ignoreFilePath,
      JSON.stringify({
        features: ["Feature1", "Feature2", "Feature3"],
      }),
    );

    const result = parseIgnoreList({ ignoreFile: ignoreFilePath });

    assert.strictEqual(result.size, 3);
    assert(result.has("Feature1"));
    assert(result.has("Feature2"));
    assert(result.has("Feature3"));
  });

  it("parseIgnoreList() should read from ignore-file when provided", () => {
    const ignoreFilePath = path.join(testDir, "ignore-kebab.json");
    fs.writeFileSync(
      ignoreFilePath,
      JSON.stringify({
        features: ["FeatureA", "FeatureB"],
      }),
    );

    const result = parseIgnoreList({ "ignore-file": ignoreFilePath });

    assert.strictEqual(result.size, 2);
    assert(result.has("FeatureA"));
    assert(result.has("FeatureB"));
  });

  it("parseIgnoreList() should combine CLI options with ignoreFile", () => {
    const ignoreFilePath = path.join(testDir, "combine.json");
    fs.writeFileSync(
      ignoreFilePath,
      JSON.stringify({
        features: ["FileFeature1", "FileFeature2"],
      }),
    );

    const result = parseIgnoreList({
      ignore: "CLIFeature1",
      ignoreFile: ignoreFilePath,
    });

    assert.strictEqual(result.size, 3);
    assert(result.has("CLIFeature1"));
    assert(result.has("FileFeature1"));
    assert(result.has("FileFeature2"));
  });

  it("parseIgnoreList() should throw error when ignoreFile does not exist", () => {
    const ignoreFilePath = path.join(testDir, "nonexistent.json");

    assert.throws(() => {
      parseIgnoreList({ ignoreFile: ignoreFilePath });
    }, /Ignore file not found/);
  });

  it("parseIgnoreList() should throw error when ignoreFile has invalid JSON", () => {
    const ignoreFilePath = path.join(testDir, "invalid.json");
    fs.writeFileSync(ignoreFilePath, "invalid json content");

    assert.throws(() => {
      parseIgnoreList({ ignoreFile: ignoreFilePath });
    }, /Failed to parse ignore file/);
  });

  it("parseIgnoreList() should handle ignoreFile with empty features array", () => {
    const ignoreFilePath = path.join(testDir, "empty-features.json");
    fs.writeFileSync(ignoreFilePath, JSON.stringify({ features: [] }));

    const result = parseIgnoreList({ ignoreFile: ignoreFilePath });

    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should handle ignoreFile with no features key", () => {
    const ignoreFilePath = path.join(testDir, "no-features.json");
    fs.writeFileSync(ignoreFilePath, JSON.stringify({}));

    const result = parseIgnoreList({ ignoreFile: ignoreFilePath });

    assert.strictEqual(result.size, 0);
  });

  it("parseIgnoreList() should skip non-string features in ignoreFile", () => {
    const ignoreFilePath = path.join(testDir, "mixed-types.json");
    fs.writeFileSync(
      ignoreFilePath,
      JSON.stringify({
        features: ["ValidFeature", null, 123, "AnotherValid", undefined],
      }),
    );

    const result = parseIgnoreList({ ignoreFile: ignoreFilePath });

    assert.strictEqual(result.size, 2);
    assert(result.has("ValidFeature"));
    assert(result.has("AnotherValid"));
  });
});

describe("CLI and API error handling", () => {
  it("determineInvocationType() should detect Node API mode when no argument provided", () => {
    const result = determineInvocationType(null);

    assert.strictEqual(result.isNodeAPI, true);
    assert.strictEqual(result.logger, null);
  });

  it("determineInvocationType() should detect Node API mode when undefined provided", () => {
    const result = determineInvocationType(undefined);

    assert.strictEqual(result.isNodeAPI, true);
    assert.strictEqual(result.logger, null);
  });

  it("determineInvocationType() should detect Node API mode when options object without logger methods", () => {
    const result = determineInvocationType({ verbose: true, module: false });

    assert.strictEqual(result.isNodeAPI, true);
    assert.strictEqual(result.logger, null);
  });

  it("determineInvocationType() should detect Node API mode and extract logger from options", () => {
    const mockLogger = { info: () => {}, error: () => {} };
    const result = determineInvocationType({ logger: mockLogger });

    assert.strictEqual(result.isNodeAPI, true);
    assert.strictEqual(result.logger, mockLogger);
  });

  it("determineInvocationType() should detect CLI mode when logger object provided", () => {
    const mockLogger = { info: () => {}, error: () => {} };
    const result = determineInvocationType(mockLogger);

    assert.strictEqual(result.isNodeAPI, false);
    assert.strictEqual(result.logger, mockLogger);
  });

  it("determineInvocationType() should detect CLI mode when object has info method", () => {
    const mockLogger = { info: () => {} };
    const result = determineInvocationType(mockLogger);

    assert.strictEqual(result.isNodeAPI, false);
    assert.strictEqual(result.logger, mockLogger);
  });

  it("determineInvocationType() should detect CLI mode when object has error method", () => {
    const mockLogger = { error: () => {} };
    const result = determineInvocationType(mockLogger);

    assert.strictEqual(result.isNodeAPI, false);
    assert.strictEqual(result.logger, mockLogger);
  });

  it("handleESVersionError() should add error to allErrors in Node API mode", () => {
    const allErrors = [];
    const result = handleESVersionError({
      errorType: "invalid",
      errorMessage: "Invalid ES version",
      logger: null,
      isNodeAPI: true,
      allErrors,
      file: "test.js",
    });

    assert.strictEqual(result.shouldContinue, true);
    assert.strictEqual(result.hasErrors, true);
    assert.strictEqual(allErrors.length, 1);
    assert.strictEqual(allErrors[0].err.message, "Invalid ES version");
    assert.strictEqual(allErrors[0].file, "test.js");
  });

  it("handleESVersionError() should use default file name when not provided", () => {
    const allErrors = [];
    handleESVersionError({
      errorType: "invalid",
      errorMessage: "Error",
      logger: null,
      isNodeAPI: true,
      allErrors,
    });

    assert.strictEqual(allErrors[0].file, "config");
  });

  it("handleESVersionError() should log error when logger provided", () => {
    const logs = [];
    const mockLogger = {
      error: (msg) => logs.push(msg),
    };

    const allErrors = [];
    handleESVersionError({
      errorType: "invalid",
      errorMessage: "Test error",
      logger: mockLogger,
      isNodeAPI: true,
      allErrors,
    });

    assert.strictEqual(logs.length, 1);
    assert.strictEqual(logs[0], "Test error");
  });
});
