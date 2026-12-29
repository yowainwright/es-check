const { test, describe } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { runChecks, loadConfig } = require("../../lib/index.js");

const testDir = path.join(__dirname, "test-files-node-api");

if (!fs.existsSync(testDir)) {
  fs.mkdirSync(testDir, { recursive: true });
}

function cleanupTestDir() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

describe("Node API Tests", () => {
  test("runChecks checks array .at() regardless of the index expression", () => {
    const file = path.join(testDir, "array-index.js");
    fs.writeFileSync(file, "function read(i) { return [1].at(i); }");
    const targets = [
      { ecmaVersion: "es2021", checkFeatures: true },
      { checkBrowser: true, browserslistQuery: "chrome 91", checkFeatures: true },
      { checkNode: 14 },
    ];
    for (const target of targets) {
      const result = runChecks([{ files: [file], ...target }]);
      assert.deepStrictEqual(
        result.errors.map(({ err }) => err.features),
        [["ArrayPrototypeAt"]],
      );
    }
  });

  test("runChecks enforces .at() support on local const arrays for ES and Node targets", () => {
    const file = path.join(testDir, "local-const.js");
    fs.writeFileSync(file, "function last() { const items = [1]; return items.at(-1); } last();");
    const check = (target) => runChecks([{ files: [file], ...target }]);
    const es2021 = check({ ecmaVersion: "es2021", checkFeatures: true });
    const node14 = check({ checkNode: 14 });
    [es2021, node14].forEach((result) => {
      assert.strictEqual(result.success, false);
      assert.deepStrictEqual(result.errors[0].err.features, ["ArrayPrototypeAt"]);
    });
    assert.strictEqual(check({ ecmaVersion: "es2022", checkFeatures: true }).success, true);
    assert.strictEqual(check({ checkNode: "16.6.0" }).success, true);
  });

  const arrayTargets = [
    ["ES2022", { ecmaVersion: "es2022", checkFeatures: true }],
    ["Node.js 18", { checkNode: 18 }],
  ];

  arrayTargets.forEach(([name, target]) => {
    test(`runChecks reports toSorted in a for...of loop with var on ${name}`, () => {
      const file = path.join(testDir, "for-of-var.js");
      fs.writeFileSync(file, "const items = [2, 1]; for (var item of items.toSorted()) {}");
      const result = runChecks([{ ...target, files: [file], cache: false }]);
      assert.deepStrictEqual(
        result.errors.map(({ err }) => err.features),
        [["ArrayToSorted"]],
      );
    });

    test(`runChecks rejects a polyfill loaded after a require argument uses toReversed on ${name}`, () => {
      const file = path.join(testDir, "late-polyfill.js");
      const use = 'require(["fs", "path"].toReversed()[0]);';
      const polyfill = 'require("core-js/modules/es.array.to-reversed");';
      const config = { ...target, files: [file], cache: false, checkForPolyfills: true };
      fs.writeFileSync(file, `${polyfill}\n${use}`);
      assert.strictEqual(runChecks([config]).success, true);

      fs.writeFileSync(file, `${use}\n${polyfill}`);
      const result = runChecks([config]);
      assert.deepStrictEqual(
        result.errors.map(({ err }) => err.features),
        [["ArrayToReversed"]],
      );
    });
  });

  const ambiguousCalls = [
    "const foo = { at() {} }; foo.at(); foo.at(-1);",
    "function last(...items) { return items.at(-1); } last(1);",
    "function last([[...items], ignored = (items = { at() {} })]) { return items.at(-1); } last([[1]]);",
    "const items = [1]; const copy = items; copy.at(-1);",
    "let arr = [1]; function last() { arr = custom; return arr.at(-1); }",
    "function last() { return arr.at(-1); } const arr = [1]; last();",
    "let mySet = []; const merge = () => mySet.union(new Set()); mySet = new Set(); merge();",
    "let ids = []; function replace() { ids = new Set(); } replace(); ids.union(other);",
    "let it = ''; it ||= [].values(); it.map(fn);",
    "let cache; (cache = new Map(), use)(cache.getOrInsert(key, value));",
    "function* gen() { yield 1; } gen().take(1);",
  ];

  ambiguousCalls.forEach((code, index) => {
    test(`runChecks skips ambiguous calls: ${code}`, () => {
      const file = path.join(testDir, `ambiguous-${index}.js`);
      fs.writeFileSync(file, code);
      const files = [file];
      const es = runChecks([{ files, ecmaVersion: "es2021", checkFeatures: true }]);
      const node = runChecks([{ files, checkNode: 16 }]);
      assert.deepStrictEqual(es, { success: true, errors: [] });
      assert.deepStrictEqual(node, { success: true, errors: [] });
    });
  });

  test("checkNode checks every file against the requested release without an ES target", () => {
    const files = ["tests/fixtures/es2020.js", "tests/fixtures/es15.js"];
    const accepted = runChecks([{ checkNode: 22, files }]);
    assert.deepStrictEqual(accepted, { success: true, errors: [] });
    const rejected = runChecks([{ checkNode: "20.10.0", files, batchSize: 1 }]);
    assert.strictEqual(rejected.success, false);
    assert.strictEqual(rejected.errors.length, 1);
    const [failure] = rejected.errors;
    assert.strictEqual(failure.file, files[1]);
    assert.deepStrictEqual(failure.err.browserDetails.PromiseWithResolvers, [
      { name: "nodejs", version: "20.10.0", requiredVersion: "22.0.0" },
    ]);
    assert.doesNotMatch(failure.err.message, /ES5|ES version|browsers/);
  });

  [
    ["AsyncAwait", "async function load() {}", "7.5.0", "7.6.0"],
    ["AsyncIteration", "async function* stream() { yield 1; }", "8.17.0", "10.0.0"],
    ["ObjectRest", "var { a, ...rest } = { a: 1, b: 2 };", "8.2.1", "8.3.0"],
    ["RegExpDotAllFlag", "/./gs;", "8.9.4", "8.10.0"],
    ["RegExpNamedCaptureGroups", "/(?<year>[0-9]{4})/;", "8.17.0", "10.0.0"],
    ["PrivateClassMethods", "class C { #read() {} }", "14.5.0", "14.6.0"],
    ["RegExpMatchIndices", "/a/d;", "14.21.3", "16.0.0"],
    ["PromiseWithResolvers", "globalThis.Promise.withResolvers();", "20.19.4", "22.0.0"],
    ["Float16Array", "new globalThis.Float16Array(2);", "20.19.4", "24.0.0"],
    ["Temporal", "globalThis.Temporal.Now.instant();", "24.21.0", "26.0.0"],
  ].forEach(([feature, source, before, requiredVersion]) => {
    test(`checkNode requires Node.js ${requiredVersion} for ${feature}`, () => {
      const file = path.join(testDir, `${feature}.js`);
      fs.writeFileSync(file, source);
      const check = (checkNode) => runChecks([{ checkNode, files: [file], cache: false }]);
      const result = check(before);
      assert.strictEqual(result.success, false);
      assert.deepStrictEqual(result.errors[0].err.browserDetails[feature], [
        { name: "nodejs", version: before, requiredVersion },
      ]);
      assert.strictEqual(check(requiredVersion).success, true);
    });
  });

  test("checkNode allows assigning Symbol.dispose on Node.js 16", () => {
    const file = path.join(testDir, "symbol-dispose-write.js");
    fs.writeFileSync(file, '(globalThis?.Symbol).dispose = Symbol("dispose");');
    const result = runChecks([{ checkNode: "16.19.0", files: [file], cache: false }]);
    assert.deepStrictEqual(result, { success: true, errors: [] });
  });

  test("checkNode allows a global assignment and reports a later read", () => {
    const writeOnly = path.join(testDir, "global-write.js");
    const readAfterWrite = path.join(testDir, "global-read.js");
    fs.writeFileSync(writeOnly, "Temporal = {};");
    fs.writeFileSync(readAfterWrite, "Temporal = {}; Temporal;");

    const files = [writeOnly, readAfterWrite];
    const result = runChecks([{ checkNode: 16, files }]);
    const failures = result.errors.map(({ file, err }) => [file, err.features]);
    assert.deepStrictEqual(failures, [[readAfterWrite, ["Temporal"]]]);
  });

  test("checkNode allows deleting globalThis.Temporal on Node.js 16", () => {
    const file = path.join(testDir, "temporal-delete.js");
    fs.writeFileSync(file, "delete globalThis.Temporal;");
    const result = runChecks([{ checkNode: "16.19.0", files: [file], cache: false }]);
    assert.deepStrictEqual(result, { success: true, errors: [] });
  });

  test("checkNode accepts backports and rejects releases with a gap in support", () => {
    const file = path.join(testDir, "node-import.mjs");
    fs.writeFileSync(file, 'import data from "x" with {type:"json"};');
    const check = (checkNode) => runChecks([{ checkNode, module: true, files: [file] }]);
    assert.strictEqual(check("18.20.0").success, true);
    assert.strictEqual(check("20.10.0").success, true);
    for (const version of ["19", "20.9.0"]) {
      const result = check(version);
      assert.strictEqual(result.success, false);
      assert.deepStrictEqual(result.errors[0].err.features, ["ImportAttributes"]);
      assert.match(result.errors[0].err.message, /requires 20\.10\.0/);
    }
  });

  test("checkNode applies ignore, allowList and polyfill options", () => {
    const files = ["tests/fixtures/es15.js"];
    const ignore = ["PromiseWithResolvers"];
    const allowList = ["ObjectGroupBy", "MapGroupBy"];
    assert.strictEqual(runChecks([{ checkNode: 20, files, ignore, allowList }]).success, true);
    const result = runChecks([{ checkNode: 20, files, ignorePolyfillable: "core-js" }]);
    assert.strictEqual(result.success, true);
  });

  test("runChecks still honors PrivateClassFields ignores for public fields", () => {
    const file = path.join(testDir, "public-fields.js");
    const ignoreFile = path.join(testDir, "legacy-field-ignores.json");
    fs.writeFileSync(file, "class User { name = ''; static count = 0; }");
    fs.writeFileSync(ignoreFile, JSON.stringify({ features: ["PrivateClassFields"] }));
    const config = { files: [file], ecmaVersion: "es2021", checkFeatures: true };
    const result = runChecks([config]);
    assert.deepStrictEqual(result.errors[0].err.features, [
      "PublicClassFields",
      "PublicStaticClassFields",
    ]);
    const legacyIgnores = [
      { ignore: "PrivateClassFields" },
      { allowList: ["PrivateClassFields"] },
      { ignoreFile },
    ];
    for (const ignores of legacyIgnores) {
      assert.strictEqual(runChecks([{ ...config, ...ignores }]).success, true);
    }
  });

  test("checkNode keeps explicit ES and browser checks active", () => {
    const files = ["tests/fixtures/es15.js"];
    const config = { files, checkNode: 22, checkFeatures: true };
    const browser = Object.assign({}, config, {
      checkBrowser: true,
      browserslistQuery: "chrome 118",
    });
    const es = Object.assign({}, config, { ecmaVersion: "es2023" });
    for (const check of [browser, es]) {
      const result = runChecks([check]);
      assert.strictEqual(result.success, false);
      assert.ok(result.errors[0].err.features.includes("PromiseWithResolvers"));
    }
    assert.strictEqual(runChecks([{ files, ecmaVersion: "es5", checkNode: 22 }]).success, false);
  });

  test("checkNode rejects invalid targets instead of falling back to ES5", () => {
    const files = ["tests/fixtures/es5.js"];
    for (const checkNode of [
      true,
      false,
      null,
      [],
      {},
      22.1,
      "",
      "22.x",
      "999",
      "22, chrome 120",
    ]) {
      const result = runChecks([{ files, checkNode }]);
      assert.strictEqual(result.success, false);
      assert.match(result.errors[0].err.message, /checkNode/);
    }
  });

  [
    ["JSON.parse(text, (k, v, context, raw = context.source) => raw);", "JSONParseSource"],
    ["JSON.parse(text, (k, v, context) => context.source);", "JSONParseSource"],
    ["const bytes = new Uint8Array(1); bytes.toHex();", "Uint8ArrayToHex"],
  ].forEach(([code, feature], index) => {
    test(`runChecks - enforces reconciled ES2026 behavior (case ${index})`, async () => {
      const file = path.join(testDir, `es2026-audit-${index}.js`);
      fs.writeFileSync(file, code);
      const config = { files: [file], checkFeatures: true, cache: false };
      const rejected = await runChecks([Object.assign({}, config, { ecmaVersion: "es2025" })]);
      assert.strictEqual(rejected.success, false);
      assert.ok(rejected.errors[0].err.features.includes(feature));
      const accepted = await runChecks([Object.assign({}, config, { ecmaVersion: "es2026" })]);
      assert.strictEqual(accepted.success, true);
    });
  });

  test("runChecks - accepts custom hex methods before ES2026", async () => {
    const file = path.join(testDir, "custom-hex-method.js");
    fs.writeFileSync(file, "const custom = {toHex() { return ''; }}; custom.toHex();");
    const result = await runChecks([
      { ecmaVersion: "es2025", files: [file], checkFeatures: true, cache: false },
    ]);
    assert.strictEqual(result.success, true);
  });

  const iteratorCases = [
    ["[1, 2].values().map(fn);", "IteratorMap"],
    ["Array(3).values().map(fn);", "IteratorMap"],
    ["String(value).matchAll(pattern).map(fn);", "IteratorMap"],
    ["Iterator.from([]);", "IteratorFrom"],
    ["const it = [1].values(); it.map(fn);", "IteratorMap"],
    ["Iterator.from(items).take(1);", "IteratorTake"],
    ["new Map().values().filter(fn);", "IteratorFilter"],
  ];

  iteratorCases.forEach(([code, feature], index) => {
    test(`runChecks - enforces ES2025 iterator helpers (case ${index})`, async () => {
      const file = path.join(testDir, `es2025-iterator-${index}.js`);
      fs.writeFileSync(file, code);
      const config = { files: [file], checkFeatures: true, cache: false };
      const rejected = await runChecks([Object.assign({}, config, { ecmaVersion: "es2024" })]);
      assert.strictEqual(rejected.success, false);
      assert.ok(rejected.errors[0].err.features.includes(feature));
      const accepted = await runChecks([Object.assign({}, config, { ecmaVersion: "es2025" })]);
      assert.strictEqual(accepted.success, true);
    });
  });

  const syntaxCases = [
    ['import data from "x" with {type: "json"};', ["ImportAttributes"]],
    ['import "x" with {};', ["ImportAttributes"]],
    ['export * from "x" with {};', ["ImportAttributes"]],
    ['import("x", options);', ["ImportOptions"]],
    ['import("x",);', ["ImportOptions"]],
    ['import("x", {with: {type: "json"}});', ["ImportAttributes", "ImportOptions"]],
    ["/(?i:pattern)/;", ["RegExpModifiers"]],
  ];

  syntaxCases.forEach(([code, features], index) => {
    test(`runChecks - enforces ES2025 syntax (case ${index})`, async () => {
      const file = path.join(testDir, `es2025-syntax-${index}.js`);
      fs.writeFileSync(file, code);
      const config = { files: [file], module: true, checkFeatures: true, cache: false };
      const rejected = await runChecks([Object.assign({}, config, { ecmaVersion: "es2024" })]);
      assert.strictEqual(rejected.success, false);
      assert.deepStrictEqual(rejected.errors[0].err.features, features);
      const accepted = await runChecks([Object.assign({}, config, { ecmaVersion: "es2025" })]);
      assert.strictEqual(accepted.success, true);
      assert.deepStrictEqual(accepted.errors, []);
    });

    test(`runChecks - preserves syntax ignores and polyfill rules (case ${index})`, async () => {
      const file = path.join(testDir, `es2025-syntax-options-${index}.js`);
      fs.writeFileSync(file, code);
      const config = {
        ecmaVersion: "es2024",
        files: [file],
        module: true,
        checkFeatures: true,
        checkForPolyfills: true,
        ignorePolyfillable: "core-js",
        cache: false,
      };
      const rejected = await runChecks([config]);
      assert.strictEqual(rejected.success, false);
      assert.deepStrictEqual(rejected.errors[0].err.features, features);
      const allowList = features.join(",");
      const accepted = await runChecks([Object.assign({}, config, { allowList })]);
      assert.strictEqual(accepted.success, true);
    });
  });

  const samsungCases = [
    ["async function f() {}", "5", "6.2-6.4"],
    ["const copy = {...source};", "7.2-7.4", "8.2"],
    ["try {} catch {}", "8.2", "9.2"],
  ];

  samsungCases.forEach(([code, before, supported], index) => {
    test(`runChecks - respects Samsung syntax boundaries (case ${index})`, async () => {
      const file = path.join(testDir, `samsung-syntax-${index}.js`);
      fs.writeFileSync(file, code);
      const config = { ecmaVersion: "checkBrowser", files: [file], cache: false };
      const rejectedConfig = Object.assign({}, config, { browserslistQuery: `samsung ${before}` });
      const acceptedConfig = Object.assign({}, config, {
        browserslistQuery: `samsung ${supported}`,
      });
      const rejected = await runChecks([rejectedConfig]);
      const accepted = await runChecks([acceptedConfig]);
      assert.strictEqual(rejected.success, false);
      assert.strictEqual(accepted.success, true);
    });
  });

  ["last 1 and_chr version", "last 1 and_ff version", "samsung 24", "op_mob 80"].forEach(
    (browserslistQuery) => {
      test(`runChecks - accepts ES6 syntax for ${browserslistQuery}`, async () => {
        const file = path.join(__dirname, "../fixtures/es6.js");
        const result = await runChecks([
          { ecmaVersion: "checkBrowser", files: [file], browserslistQuery, cache: false },
        ]);
        assert.strictEqual(result.success, true);
        assert.deepStrictEqual(result.errors, []);
      });
    },
  );

  const featureCases = [
    ["ObjectSpread", 9, "const copy = {...source};"],
    ["AsyncIteration", 9, "async function consume() { for await (const item of source) {} }"],
    ["RegExpDotAllFlag", 9, "/./s;"],
    ["RegExpUnicodeSetFlag", 15, "/[a&&b]/v;"],
    ["ArrayFromAsync", 17, "try {} catch ({items = Array.fromAsync([])}) {}"],
    ["ArrayFromAsync", 17, "tag`${Array.fromAsync([])}`;"],
    ["ArrayFromAsync", 17, 'Array["fromAsync"]([]);'],
    ["MapGetOrInsert", 17, "const cache = new Map(); cache.getOrInsert(key, value);"],
    ["MapGetOrInsert", 17, "new WeakMap().getOrInsert(key, value);"],
    ["class", 6, "var C = class {};"],
    ["ObjectRest", 9, "var { a, ...rest } = { a: 1, b: 2 };"],
  ];

  featureCases.forEach(([feature, minVersion, code], index) => {
    test(`runChecks - enforces the version of ${feature} (case ${index})`, async () => {
      const file = path.join(testDir, `feature-regression-${index}.js`);
      fs.writeFileSync(file, code);
      const config = { files: [file], checkFeatures: true, cache: false };
      const rejected = await runChecks([{ ...config, ecmaVersion: `es${minVersion - 1}` }]);
      assert.strictEqual(rejected.success, false);
      assert.strictEqual(rejected.errors.length, 1);
      assert.deepStrictEqual(rejected.errors[0].err.features, [feature]);
      const accepted = await runChecks([{ ...config, ecmaVersion: `es${minVersion}` }]);
      assert.strictEqual(accepted.success, true);
      assert.deepStrictEqual(accepted.errors, []);
    });
  });

  test("runChecks - accepts custom computed methods and invalidated member receivers", async () => {
    const file = path.join(testDir, "custom-receiver-regression.js");
    fs.writeFileSync(
      file,
      'const fromAsync = "from"; Array[fromAsync]([]); const holder = {}; ' +
        "holder.items = new Map(); holder[key] = custom; holder.items.getOrInsert(key, value);",
    );
    const config = { ecmaVersion: "es2025", files: [file], checkFeatures: true, cache: false };
    const result = await runChecks([config]);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle missing files gracefully", async () => {
    const config = [
      {
        ecmaVersion: "es5",
        files: [path.join(testDir, "nonexistent.js")],
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
  });

  test("runChecks - should work with options object but no logger", async () => {
    const es5File = path.join(testDir, "es5.js");
    fs.writeFileSync(es5File, "var x = 5;");

    const config = [
      {
        ecmaVersion: "es5",
        files: [es5File],
      },
    ];

    const result = await runChecks(config, {});
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle invalid ecmaVersion without exiting", async () => {
    const es5File = path.join(testDir, "invalid-version.js");
    fs.writeFileSync(es5File, "var x = 5;");

    const config = [
      {
        ecmaVersion: "es99",
        files: [es5File],
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
    assert(result.errors[0].err.message.includes("Invalid ecmaScript version"));
  });

  test("runChecks - should handle missing ecmaVersion without exiting", async () => {
    const config = [
      {
        files: ["*.js"],
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
    assert(result.errors[0].err.message.includes("ecmaScript version"));
  });

  test("runChecks - should handle no files specified without exiting", async () => {
    const config = [
      {
        ecmaVersion: "es5",
        files: [],
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
    assert(result.errors[0].err.message.includes("file patterns"));
  });

  test("runChecks - should handle glob patterns with no matches", async () => {
    const config = [
      {
        ecmaVersion: "es5",
        files: [path.join(testDir, "*.xyz")],
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
    assert(result.errors[0].err.message.includes("Did not find any files"));
  });

  test("runChecks - should detect ES6 features in ES5 mode", async () => {
    const es6File = path.join(testDir, "features.js");
    fs.writeFileSync(
      es6File,
      `
    const arrow = () => {};
    class MyClass {}
    let template = \`hello\`;
  `,
    );

    const config = [
      {
        ecmaVersion: "es5",
        files: [es6File],
        checkFeatures: true,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
  });

  test("runChecks - should pass when features match version", async () => {
    const es6File = path.join(testDir, "valid-es6.js");
    fs.writeFileSync(
      es6File,
      `
    const arrow = () => {};
    class MyClass {}
    let template = \`hello\`;
  `,
    );

    const config = [
      {
        ecmaVersion: "es6",
        files: [es6File],
        checkFeatures: true,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle ES modules when module option is set", async () => {
    const moduleFile = path.join(testDir, "module.js");
    fs.writeFileSync(
      moduleFile,
      `
    import fs from 'fs';
    export const myFunc = () => {};
  `,
    );

    const config = [
      {
        ecmaVersion: "es6",
        files: [moduleFile],
        module: true,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should fail ES modules when module option is not set", async () => {
    const moduleFile = path.join(testDir, "module-fail.js");
    fs.writeFileSync(
      moduleFile,
      `
    import fs from 'fs';
    export const myFunc = () => {};
  `,
    );

    const config = [
      {
        ecmaVersion: "es6",
        files: [moduleFile],
        module: false,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
  });

  test("runChecks - should process multiple configs and aggregate errors", async () => {
    const es5File = path.join(testDir, "multi-es5.js");
    const es6File = path.join(testDir, "multi-es6.js");

    fs.writeFileSync(es5File, "var x = 5;");
    fs.writeFileSync(es6File, "const y = 10;");

    const configs = [
      {
        ecmaVersion: "es5",
        files: [es5File],
      },
      {
        ecmaVersion: "es5",
        files: [es6File],
      },
    ];

    const result = await runChecks(configs);
    assert.strictEqual(result.success, false);
    assert(result.errors.length > 0);
    assert(result.errors.some((e) => e.file === es6File));
  });

  test("runChecks - should handle all configs passing", async () => {
    const es5File = path.join(testDir, "valid-es5.js");
    const es6File = path.join(testDir, "valid-es6.js");

    fs.writeFileSync(es5File, "var x = 5;");
    fs.writeFileSync(es6File, "const y = 10;");

    const configs = [
      {
        ecmaVersion: "es5",
        files: [es5File],
      },
      {
        ecmaVersion: "es6",
        files: [es6File],
      },
    ];

    const result = await runChecks(configs);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("loadConfig - should load default config", async () => {
    const configs = await loadConfig();
    assert(Array.isArray(configs));
    assert(configs.length >= 1);
  });

  test("loadConfig - should load custom config file", async () => {
    const configFile = path.join(testDir, ".escheckrc");
    const configContent = {
      ecmaVersion: "es6",
      files: ["src/**/*.js"],
    };
    fs.writeFileSync(configFile, JSON.stringify(configContent));

    const configs = await loadConfig(configFile);
    assert(Array.isArray(configs));
    assert.strictEqual(configs[0].ecmaVersion, "es6");
    assert.deepStrictEqual(configs[0].files, ["src/**/*.js"]);
  });

  test("loadConfig - should handle array configs", async () => {
    const configFile = path.join(testDir, ".escheckrc");
    const configContent = [
      { ecmaVersion: "es5", files: ["lib/**/*.js"] },
      { ecmaVersion: "es6", files: ["src/**/*.js"] },
    ];
    fs.writeFileSync(configFile, JSON.stringify(configContent));

    const configs = await loadConfig(configFile);
    assert(Array.isArray(configs));
    assert.strictEqual(configs.length, 2);
    assert.strictEqual(configs[0].ecmaVersion, "es5");
    assert.strictEqual(configs[1].ecmaVersion, "es6");
  });

  test("runChecks - should handle null as second argument", async () => {
    const es5File = path.join(testDir, "null-logger.js");
    fs.writeFileSync(es5File, "var x = 5;");

    const config = [
      {
        ecmaVersion: "es5",
        files: [es5File],
      },
    ];

    const result = await runChecks(config, null);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle undefined as second argument", async () => {
    const es5File = path.join(testDir, "undefined-logger.js");
    fs.writeFileSync(es5File, "var x = 5;");

    const config = [
      {
        ecmaVersion: "es5",
        files: [es5File],
      },
    ];

    const result = await runChecks(config, undefined);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle allowHashBang option", async () => {
    const hashbangFile = path.join(testDir, "hashbang.js");
    fs.writeFileSync(hashbangFile, "#!/usr/bin/env node\nvar x = 5;");

    const config = [
      {
        ecmaVersion: "es5",
        files: [hashbangFile],
        allowHashBang: true,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should handle looseGlobMatching option", async () => {
    const config = [
      {
        ecmaVersion: "es5",
        files: [path.join(testDir, "*.nonexistent")],
        looseGlobMatching: true,
      },
    ];

    const result = await runChecks(config);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should pass object method shorthand and property shorthand with ios >= 9 browserslist query", async () => {
    const file = path.join(testDir, "ios9-object-shorthand.js");
    fs.writeFileSync(
      file,
      `var x = {
  get() {
    return 123;
  },
};

var i = 123;
var v = {
  i,
};`,
    );

    const result = await runChecks([
      {
        ecmaVersion: "checkBrowser",
        browserslistQuery: "ios >= 9",
        files: [file],
        cache: false,
      },
    ]);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test("runChecks - should pass arrow functions and template literals with ios >= 9 browserslist query", async () => {
    const file = path.join(testDir, "ios9-es6-features.js");
    fs.writeFileSync(
      file,
      `const double = (x) => x * 2;
const name = "world";
const greeting = \`hello \${name}\`;
const [first, ...rest] = [1, 2, 3];`,
    );

    const result = await runChecks([
      {
        ecmaVersion: "checkBrowser",
        browserslistQuery: "ios >= 9",
        files: [file],
        cache: false,
      },
    ]);
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.errors, []);
  });
});

process.on("exit", cleanupTestDir);
