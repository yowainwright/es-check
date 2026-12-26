const { describe, it, test } = require("node:test");
const assert = require("node:assert/strict");
const acorn = require("acorn");
const bcd = require("@mdn/browser-compat-data");
const { FEATURE_CORE_JS_MODULES } = require("../../../lib/constants/polyfills");
const { FEATURE_BROWSER_SUPPORT } = require("../../../lib/constants/browserslist");
const { getESVersionFromBrowserslist, getTargetBrowsers } = require("../../../lib/manager");
const { createSilentLogger, parse } = require("../../helpers");
const {
  detectFeatures,
  detectInstalledPropertiesFromAST,
  detectResourceManagementFromAST,
  detectPolyfills,
  filterPolyfilled,
  filterPolyfillableFeatures,
  getPolyfillableFeatures,
  compareVersions,
  isVersionSupported,
  getUnsupportedBrowsers,
  formatFeatureWithBrowsers,
  formatTargetBrowsers,
} = require("../../../lib/detector");

describe("detectFeatures / Basic functionality", () => {
  it("checks Node syntax and built-ins after applying ignores and polyfills", () => {
    const code =
      "Object.groupBy = function () {}; Object.groupBy(items, key); Promise.withResolvers(); x?.y;";
    const ast = parse(code, "script");
    const nodeTarget = { name: "nodejs", version: "12.0.0" };
    const options = { ast, nodeTarget, checkForPolyfills: true };
    const ignore = new Set(["PromiseWithResolvers"]);
    assert.throws(
      () => detectFeatures(code, null, ignore, options),
      (error) => {
        assert.deepStrictEqual(error.features, ["OptionalChaining"]);
        assert.match(error.message, /requires 14\.0\.0/);
        return true;
      },
    );
  });

  it("checks a typeof-guarded call against Node even when the ES and browser checks allow it", () => {
    const code = 'if (typeof Array.prototype.toSorted === "function") [1].toSorted();';
    const ast = parse(code, "script");
    const nodeTarget = { name: "nodejs", version: "18.20.0" };
    const targetBrowsers = [{ name: "chrome", version: "100" }];
    const check = (version, options) =>
      detectFeatures(code, version, new Set(), { ast, ...options });
    assert.throws(() => check(null, { nodeTarget }), { features: ["ArrayToSorted"] });
    assert.deepStrictEqual(check(13, { targetBrowsers }).unsupportedFeatures, []);
    assert.deepStrictEqual(check(13, {}).unsupportedFeatures, []);
  });

  it("limits a guarded call to the Node target when checking multiple targets", () => {
    const code = 'typeof Promise.withResolvers === "function" && Promise.withResolvers();';
    const ast = parse(code, "script");
    const targetBrowsers = [{ name: "chrome", version: "100" }];
    const check = (version, browsers) => {
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, 13, new Set(), { ast, nodeTarget, targetBrowsers: browsers });
    };
    assert.strictEqual(check("22.0.0").foundFeatures.PromiseWithResolvers, true);
    assert.deepStrictEqual(check("22.0.0", targetBrowsers).unsupportedFeatures, []);
    assert.throws(() => check("18.20.0", targetBrowsers), {
      browserDetails: {
        PromiseWithResolvers: [{ name: "nodejs", version: "18.20.0", requiredVersion: "22.0.0" }],
      },
    });
  });

  it("keeps unguarded calls active for every target alongside guarded Node calls", () => {
    const guarded = 'if (typeof Array.prototype.toSorted === "function") [1].toSorted();';
    const nodeTarget = { name: "nodejs", version: "22.0.0" };
    const targetBrowsers = [{ name: "chrome", version: "100" }];
    for (const code of [guarded + "[2].toSorted();", "[2].toSorted();" + guarded]) {
      const ast = parse(code, "script");
      const check = () => detectFeatures(code, 13, new Set(), { ast, nodeTarget, targetBrowsers });
      assert.throws(check, /ArrayToSorted.*chrome 100 requires 110/);
    }
  });

  it("checks guarded global references against Node while allowing typeof probes and local names", () => {
    const nodeTarget = { name: "nodejs", version: "18.20.0" };
    const check = (code) => {
      const ast = parse(code, "script");
      return detectFeatures(code, null, new Set(), { ast, nodeTarget });
    };
    const probes = "typeof Temporal; typeof Symbol.dispose; typeof Array.prototype.toSorted;";
    assert.deepStrictEqual(check(probes).unsupportedFeatures, []);
    const guarded = 'typeof Temporal !== "undefined" ? Temporal.Now.instant() : null;';
    assert.deepStrictEqual(
      check(`function local(Temporal) { ${guarded} }`).unsupportedFeatures,
      [],
    );
    assert.throws(() => check(guarded), { features: ["Temporal"] });
  });

  it("distinguishes a typeof globalThis probe from a use on Node 10", () => {
    const nodeTarget = { name: "nodejs", version: "10.24.1" };
    const check = (code) => detectFeatures(code, null, new Set(), { ast: parse(code), nodeTarget });
    const probe = check("typeof globalThis;");
    assert.deepStrictEqual(probe.unsupportedFeatures, []);
    assert.strictEqual(probe.foundFeatures.globalThis, false);
    assert.throws(() => check('typeof globalThis !== "undefined" && globalThis;'), {
      features: ["globalThis"],
    });
  });

  it("preserves ES and browser results for globalThis when adding a Node target", () => {
    const nodeTarget = { name: "nodejs", version: "18.20.0" };
    const targetBrowsers = [{ name: "chrome", version: "60" }];
    const guarded = 'typeof globalThis !== "undefined" && globalThis;';
    for (const code of ["typeof globalThis;", guarded]) {
      const ast = parse(code, "script");
      const check = (options) => detectFeatures(code, 9, new Set(), { ast, ...options });
      assert.throws(() => check({}), { features: ["globalThis"] });
      assert.throws(() => check({ nodeTarget }), { features: ["globalThis"] });
      assert.throws(() => check({ targetBrowsers }), /globalThis.*chrome 60/);
      assert.throws(() => check({ targetBrowsers, nodeTarget }), /globalThis.*chrome 60/);
    }
  });

  it("checks actual globalThis uses after a probe against every requested target", () => {
    const nodeTarget = { name: "nodejs", version: "10.24.1" };
    const check = (code) => detectFeatures(code, 11, new Set(), { ast: parse(code), nodeTarget });
    assert.deepStrictEqual(check("typeof globalThis;").unsupportedFeatures, []);
    assert.throws(() => check("typeof globalThis; globalThis.foo;"), /globalThis.*nodejs 10/);
  });

  it("honors explicit ignores and matching polyfills for guarded calls on Node", () => {
    const nodeTarget = { name: "nodejs", version: "18.20.0" };
    const call =
      'if (typeof Uint8Array.prototype.toSorted === "function") new Uint8Array(2).toSorted();';
    const check = (prefix, ignore = new Set()) => {
      const code = prefix + call;
      const ast = parse(code, "script");
      return detectFeatures(code, null, ignore, { ast, nodeTarget, checkForPolyfills: true });
    };
    assert.deepStrictEqual(check("", new Set(["ArrayToSorted"])).unsupportedFeatures, []);
    assert.throws(() => check("Array.prototype.toSorted = function () {};"), {
      features: ["ArrayToSorted"],
    });
    const matched = check("Uint8Array.prototype.toSorted = function () {};");
    assert.deepStrictEqual(matched.unsupportedFeatures, []);
  });

  it("requires a matching import for a typeof-guarded Node call with core-js", () => {
    const nodeTarget = { name: "nodejs", version: "18.20.0" };
    const check = (method) => {
      const code = `
        require("core-js/modules/es.array.${method}");
        if (typeof Array.prototype.toSorted === "function") [1].toSorted();
      `;
      const ast = parse(code, "script");
      return detectFeatures(code, null, new Set(), { ast, nodeTarget, checkForPolyfills: true });
    };
    assert.throws(() => check("find-last"), { features: ["ArrayToSorted"] });
    assert.deepStrictEqual(check("to-sorted").unsupportedFeatures, []);
  });

  it("keeps guarded Node receivers separate from polyfilled ES receivers", () => {
    const code = `
      Array.prototype.toSorted = function () {};
      [1].toSorted();
      if (typeof Uint8Array.prototype.toSorted === "function") new Uint8Array(2).toSorted();
    `;
    const ast = parse(code, "script");
    const check = (version) => {
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, 13, new Set(), { ast, nodeTarget, checkForPolyfills: true });
    };
    assert.deepStrictEqual(check("22.0.0").unsupportedFeatures, []);
    assert.throws(() => check("18.20.0"), /ArrayToSorted.*nodejs 18/);
  });

  it("requires Node 23 for duplicate capture names in different alternatives", () => {
    const code = "/(?<year>[0-9]{4})-|(?<year>[0-9]{2})/;";
    const ast = parse(code, "script");
    const check = (version) => {
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, null, new Set(), { ast, nodeTarget });
    };
    assert.throws(() => check("22.20.0"), /DuplicateNamedCaptureGroups.*requires 23\.0\.0/);
    assert.deepStrictEqual(check("23.0.0").unsupportedFeatures, []);
  });

  it("accepts a custom .at() on a reassigned variable in a closure on Node 14", () => {
    const code = `
      let ids = [1];
      const read = () => ids.at(0);
      ids = { at() { return 1; } };
      read();
    `;
    const ast = parse(code, "script");
    const nodeTarget = { name: "nodejs", version: "14.21.3" };
    const result = detectFeatures(code, null, new Set(), { ast, nodeTarget });
    assert.strictEqual(result.foundFeatures.ArrayPrototypeAt, false);
  });

  it("requires Node 22 for union on a Set regardless of the variable name", () => {
    const code = "const ids = new Set(); ids.union(new Set());";
    const ast = parse(code, "script");
    const check = (version) => {
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, null, new Set(), { ast, nodeTarget });
    };
    assert.throws(() => check("20.19.4"), /SetUnion.*requires 22\.0\.0/);
    assert.deepStrictEqual(check("22.0.0").unsupportedFeatures, []);
  });

  it("does not treat a custom union call as native after a later Set assignment", () => {
    const code = `
      let ids = { union() { return []; } };
      const merge = () => ids.union([]);
      merge();
      ids = new Set();
    `;
    const ast = parse(code, "script");
    const nodeTarget = { name: "nodejs", version: "20.19.4" };
    const result = detectFeatures(code, null, new Set(), { ast, nodeTarget });
    assert.strictEqual(result.foundFeatures.SetUnion, false);
  });

  it("requires Node 14.8 only when a for-await loop runs at module level", () => {
    const loop = "for await (const item of []) {}";
    const check = (code, version) => {
      const ast = parse(code, "module");
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, null, new Set(), { ast, nodeTarget });
    };
    assert.throws(() => check(loop, "14.7.0"), /TopLevelAwait.*requires 14\.8\.0/);
    assert.deepStrictEqual(check(loop, "14.8.0").unsupportedFeatures, []);
    assert.doesNotThrow(() => check(`async function read() { ${loop} }`, "14.7.0"));
    assert.doesNotThrow(() => check("for (const item of []) {}", "14.7.0"));
  });

  it("reports missing Node data instead of assuming compatibility", () => {
    const code = "[1].group(key);";
    const ast = parse(code, "script");
    const nodeTarget = { name: "nodejs", version: "22.0.0" };
    assert.throws(
      () => detectFeatures(code, null, new Set(), { ast, nodeTarget }),
      /ArrayPrototypeGroup.*unknown support/,
    );
  });

  it("should throw when AST is not provided", () => {
    const code = "const x = 1;";

    assert.throws(() => detectFeatures(code, 6, new Set(), {}), {
      message: "AST is required for feature detection",
    });
  });

  it("should throw when options is omitted", () => {
    const code = "const x = 1;";

    assert.throws(() => detectFeatures(code, 6, new Set()), {
      message: "AST is required for feature detection",
    });
  });

  it("should detect ES6 features", () => {
    const code = `
        const x = 1;
        let y = 2;
        class MyClass {}
        () => {};
      `;

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 6, new Set(), {
      ast: parse(code, "script"),
    });

    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES6 features");
    assert.strictEqual(unsupportedFeatures.length, 0, "No unsupported features for ES6");
  });

  it("should detect unsupported features for lower versions", () => {
    const code = `
        const x = 1;
        let y = 2;
      `;

    try {
      detectFeatures(code, 5, new Set(), { ast: parse(code, "script") });
      assert.fail("Should throw for ES5 with ES6 features");
    } catch (error) {
      assert(error, "Should throw an error for ES6 features in ES5");
      assert(error.features && error.features.length > 0, "Error should contain features property");
    }
  });

  it("should respect the ignoreList", () => {
    const code = `
        const x = 1;
        let y = 2;
      `;

    const ignoreList = new Set(["let", "const"]);

    try {
      const { unsupportedFeatures } = detectFeatures(code, 5, ignoreList, {
        ast: parse(code, "script"),
      });
      assert.strictEqual(
        unsupportedFeatures.length,
        0,
        "Should have no unsupported features when they are in ignoreList",
      );
    } catch (error) {
      assert.fail("Should not throw when features are in ignoreList");
    }
  });

  it("should not report shadowed global built-ins as unsupported features", () => {
    const code = `
        var Promise = function(executor) {
          executor(function() {});
        };

        new Promise(function(resolve) {
          resolve();
        });
      `;

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Promise, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a locally declared Promise");
    }
  });

  it("should report unsupported global references", () => {
    const code = "new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should allow assigned global references", () => {
    const code = `
        Proxy = function(target) {
          return target;
        };
        new Proxy(target, handler);
      `;

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for an assigned global polyfill");
    }
  });

  it("should allow sequence-assigned global references", () => {
    const code = "(Proxy = function() {}), new Proxy(target, handler);";

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a sequence-assigned global polyfill");
    }
  });

  it("should allow block-assigned global references", () => {
    const code = "{ Proxy = function() {}; } new Proxy(target, handler);";

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a block-assigned global polyfill");
    }
  });

  it("should not report array-destructured global references", () => {
    const code = "[Proxy] = shims; new Proxy(target, handler);";

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
      ast: parse(code, "script"),
    });

    assert.strictEqual(foundFeatures.Proxy, false);
    assert.strictEqual(unsupportedFeatures.includes("Proxy"), false);
  });

  it("should not report object-destructured global references", () => {
    const code = "({ Proxy } = shims); new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => {
        assert.strictEqual(error.features.includes("Proxy"), false);
        return error.features.includes("Destructuring");
      },
    );
  });

  it("should report unsupported globals before later assignments", () => {
    const code = "new Proxy(target, handler); Proxy = function() {};";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals before later assignments in the same sequence", () => {
    const code = "(new Proxy(target, handler), Proxy = function() {});";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should allow try-assigned global references", () => {
    const code = "try { Proxy = function() {}; } finally {} new Proxy(target, handler);";

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a try-assigned global polyfill");
    }
  });

  it("should allow for-init-assigned globals in loop bodies", () => {
    const code = "for (Proxy = function() {}; ready; tick()) { new Proxy(target, handler); }";

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a for-init-assigned global polyfill");
    }
  });

  it("should report unsupported globals with conditional assignments", () => {
    const code = "if (false) { Proxy = function() {}; } new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals with compound assignments", () => {
    const code = "Proxy += value; new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals with logical assignments", () => {
    const code = "Proxy &&= function() {}; new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should allow typeof global guards", () => {
    const code = 'typeof Promise !== "undefined";';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Promise, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for typeof global guards");
    }
  });

  it("should allow Babel typeof helper guards", () => {
    const code = `
        function _typeof(obj) {
          "@babel/helpers - typeof";
          return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator
            ? function(obj) { return typeof obj; }
            : function(obj) {
              return obj && "function" == typeof Symbol && obj.constructor === Symbol
                && obj !== Symbol.prototype ? "symbol" : typeof obj;
            }, _typeof(obj);
        }
      `;

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Symbol, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for Babel typeof helper guards");
    }
  });

  it("should allow regenerator typeof ternary guards", () => {
    const code = 'var $Symbol = typeof Symbol === "function" ? Symbol : {};';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Symbol, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for regenerator typeof ternary guards");
    }
  });

  it("should allow if-statement typeof global guards", () => {
    const code = 'if (typeof Reflect !== "undefined") { Reflect.get(a, b); }';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for if-statement typeof global guards");
    }
  });

  [
    ["Float16Array", 13, "typeof Float16Array.prototype;"],
    [
      "Reflect",
      5,
      'function yes(x) { return true; } if (yes(typeof Reflect !== "undefined")) Reflect.get(a, b);',
    ],
  ].forEach(([feature, version, code]) => {
    it(`reports the unsupported ${feature} read`, () => {
      const ast = parse(code, "script");
      const check = () => detectFeatures(code, version, new Set(), { ast });
      assert.throws(check, { features: [feature] });
    });
  });

  it("should allow member typeof guards", () => {
    const code = `
      export const b = (s) => typeof String.prototype.isWellFormed === "function" ? s.isWellFormed() : true;
      export const c = (x) => typeof Uint8Array.fromBase64 === "function" ? Uint8Array.fromBase64(x) : null;
    `;

    const { unsupportedFeatures } = detectFeatures(code, 13, new Set(), {
      ast: parse(code, "module"),
    });

    assert.deepStrictEqual(unsupportedFeatures, []);
  });

  it("accepts a guarded template literal on ES2017", () => {
    const code =
      'if (typeof String.prototype.isWellFormed === "function") `hello ${name}`.isWellFormed();';
    const result = detectFeatures(code, 8, new Set(), { ast: parse(code, "script") });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  it("still checks the factory inside a guarded Promise call", () => {
    const code =
      'if (typeof Promise.prototype.finally === "function") Array.fromAsync(xs).finally(cleanup);';
    const check = () => detectFeatures(code, 8, new Set(), { ast: parse(code, "script") });
    assert.throws(check, { features: ["ArrayFromAsync"] });
  });

  [
    [8, "Promise", "finally", "Promise.resolve(42).finally(cleanup)", "PromiseFinally"],
    [8, "String", "isWellFormed", "String.raw`hello`.isWellFormed()", "StringIsWellFormed"],
    [13, "ArrayBuffer", "transfer", "new ArrayBuffer(8).transfer()", "ArrayBufferTransfer"],
    [
      13,
      "DataView",
      "getFloat16",
      "new DataView(new ArrayBuffer(8)).getFloat16(0)",
      "DataViewGetFloat16",
    ],
    [
      8,
      "Promise",
      "finally",
      "new Promise(resolve => resolve()).finally(cleanup)",
      "PromiseFinally",
    ],
  ].forEach(([version, builtin, method, call, feature]) => {
    const guard = `typeof ${builtin}.prototype.${method} === "function"`;

    it(`accepts a guarded ${call}`, () => {
      const code = `if (${guard}) ${call};`;
      const result = detectFeatures(code, version, new Set(), {
        ast: parse(code, "script"),
      });
      assert.deepStrictEqual(result.unsupportedFeatures, []);
    });

    it(`reports ${call} when ${builtin} is shadowed inside the guard`, () => {
      const code = `if (${guard}) { const ${builtin} = other; ${call}; }`;
      const check = () => detectFeatures(code, version, new Set(), { ast: parse(code, "script") });
      assert.throws(check, { features: [feature] });
    });
  });

  it("should report member features outside typeof guards", () => {
    const code = 'typeof String.prototype.isWellFormed === "function"; s.isWellFormed();';

    assert.throws(
      () => detectFeatures(code, 13, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("StringIsWellFormed"),
    );
  });

  it("reports a captured array replaced by a typed array before the call", () => {
    const code = `
      let data = [];
      const sort = () => typeof Array.prototype.toSorted === "function"
        ? data.toSorted() : data.slice().sort();
      data = new Uint8Array([2, 1]);
      sort();
    `;
    const ast = parse(code, "module");
    const check = () => detectFeatures(code, 13, new Set(), { ast });
    assert.throws(check, { features: ["ArrayToSorted"] });
  });

  [
    ["Array", "Uint8Array"],
    ["Uint8Array", "Array"],
  ].forEach(([original, replacement]) => {
    it(`keeps a ${original} polyfill from masking a captured ${replacement}`, () => {
      const path = `${original}.prototype.toSorted`;
      const code = `
        if (!${path}) ${path} = function () {};
        var data = new ${original}(2);
        function sort() {
          if (typeof ${path} === "function") return data.toSorted();
        }
        data = new ${replacement}(2);
        sort();
      `;
      const options = { ast: parse(code, "script"), checkForPolyfills: true };
      const check = () => detectFeatures(code, 13, new Set(), options);
      assert.throws(check, { features: ["ArrayToSorted"] });
    });
  });

  it("should report globals in disjunctive typeof guards", () => {
    const code = 'if (fallback || typeof Reflect !== "undefined") { Reflect.get(a, b); }';

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should allow negative typeof or guards", () => {
    const code = 'typeof Reflect === "undefined" || Reflect.get(a, b);';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a negative typeof or guard");
    }
  });

  it("should report globals in member typeof or guards", () => {
    const code = 'typeof Reflect.get === "undefined" || Reflect.get(a, b);';

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should report globals in positive typeof or guards", () => {
    const code = 'typeof Reflect !== "undefined" || Reflect.get(a, b);';

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should report globals in compound false typeof or guards", () => {
    const code = '(typeof Reflect === "undefined" && condition) || Reflect.get(a, b);';

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should allow compound true typeof and guards", () => {
    const code = '(typeof Reflect !== "undefined" && condition) && Reflect.get(a, b);';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a compound true typeof and guard");
    }
  });

  it("should allow nested ternary typeof guards", () => {
    const code = 'if (condition ? typeof Reflect !== "undefined" : false) { Reflect.get(a, b); }';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for nested ternary typeof guards");
    }
  });

  it("should allow negative typeof else guards", () => {
    const code =
      'if (typeof Reflect === "undefined") { installShim(); } else { Reflect.get(a, b); }';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a negative typeof else guard");
    }
  });

  it("should allow negative typeof ternary alternates", () => {
    const code = 'typeof Reflect === "undefined" ? installShim() : Reflect.get(a, b);';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
        ast: parse(code, "script"),
      });

      assert.strictEqual(foundFeatures.Reflect, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a negative typeof ternary alternate");
    }
  });

  it("should report globals in negative typeof consequents", () => {
    const code = 'if (typeof Reflect === "undefined") { Reflect.get(a, b); }';

    assert.throws(
      () => detectFeatures(code, 5, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("Reflect"),
    );
  });
});

describe("detectFeatures / detectPolyfills", () => {
  const call = 'Object.hasOwn({}, "x");';
  const guarded = 'if (typeof Object.hasOwn === "function") ' + call;
  const nodeTarget = { name: "nodejs", version: "14.21.3" };
  const check = (code) => {
    const ast = parse(code, "module");
    return detectFeatures(code, null, new Set(), { ast, checkForPolyfills: true, nodeTarget });
  };

  [
    "/* polyfill */",
    '// require("core-js/modules/es.object.has-own");',
    '/* import "core-js/modules/es.object.has-own"; */',
    `const example = 'require("core-js/modules/es.object.has-own")';`,
    'require("core-js/modules/es.array.find-last");',
    'function require() {} require("core-js/modules/es.object.has-own");',
    'if (flag) require("core-js/modules/es.object.has-own");',
  ].forEach((prefix) => {
    it(`requires a real Object.hasOwn polyfill after ${prefix}`, () => {
      for (const use of [call, guarded]) {
        assert.throws(() => check(prefix + "\n" + use), { features: ["ObjectHasOwn"] });
      }
    });
  });

  [
    'import "core-js/modules/es.object.has-own.js";',
    'require("core-js/modules/es.object.has-own");',
    'const shim = require("core-js/actual/object/has-own");',
    "Object.hasOwn = function () {};",
  ].forEach((prefix) => {
    it(`accepts guarded and direct calls after ${prefix}`, () => {
      for (const use of [call, guarded]) {
        assert.deepStrictEqual(check(prefix + use).unsupportedFeatures, []);
      }
    });
  });

  it("keeps the ES check active when a comment mentions a polyfill", () => {
    const code = "/* polyfill */ " + call;
    const ast = parse(code, "script");
    const options = { ast, checkForPolyfills: true };
    assert.throws(() => detectFeatures(code, 12, new Set(), options), {
      features: ["ObjectHasOwn"],
    });
  });

  it("rejects a require after the unsupported call", () => {
    const code = call + 'require("core-js/modules/es.object.has-own");';
    assert.throws(() => check(code), { features: ["ObjectHasOwn"] });
  });

  it("recognizes a core-js require after CommonJS module metadata", () => {
    const marker = 'Object.defineProperty(exports, "__esModule", { value: true });';
    const shim = 'require("core-js/modules/es.object.has-own");';
    const headers = [
      marker,
      marker + "exports.default = void 0;",
      "exports.__esModule = true; exports.a = exports.b = void 0;",
    ];
    for (const header of headers) {
      const code = '"use strict";' + header + shim + call;
      const options = { ast: parse(code, "script"), checkForPolyfills: true };
      assert.deepStrictEqual(detectFeatures(code, 12, new Set(), options).unsupportedFeatures, []);
      assert.deepStrictEqual(check(code).unsupportedFeatures, []);
    }
  });

  it("does not count a later require when an export initializer uses the feature", () => {
    const shim = 'require("core-js/modules/es.object.has-own");';
    const use = 'Object.hasOwn({}, "x")';
    const initializers = [
      `Object.defineProperty(exports, "__esModule", { value: ${use} });`,
      `exports.default = void ${use};`,
    ];
    for (const init of initializers) {
      assert.throws(() => check(init + shim), { features: ["ObjectHasOwn"] });
    }
  });

  it("recognizes the matching polyfill for guarded .at() on a captured const array", () => {
    const code = `
      require("core-js/modules/es.array.at");
      const ids = [1];
      function read() {
        if (typeof Array.prototype.at === "function") return ids.at(0);
      }
      read();
    `;
    const options = { ast: parse(code, "script"), checkForPolyfills: true };
    const result = detectFeatures(code, 12, new Set(), options);
    assert.strictEqual(result.foundFeatures.ArrayPrototypeAt, true);
    assert.strictEqual(check(code).foundFeatures.ArrayPrototypeAt, true);
  });

  it("accepts a matching array polyfill on a local variable with or without a guard", () => {
    const prefix = 'require("core-js/modules/es.array.at");';
    const guard = 'if (typeof Array.prototype.at === "function")';
    for (const condition of ["", guard]) {
      const code = prefix + `function read() { const ids = [1]; ${condition} return ids.at(0); }`;
      assert.strictEqual(check(code).foundFeatures.ArrayPrototypeAt, true);
    }
  });

  it("should detect polyfills when checkForPolyfills is enabled", () => {
    const code = `
        import 'core-js/modules/es.array.to-sorted';

        const arr = [3, 1, 2];
        const sorted = arr.toSorted();
      `;

    const options = { checkForPolyfills: true, ast: parse(code, "module") };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, new Set(), options);
      assert.strictEqual(
        unsupportedFeatures.length,
        0,
        "Should have no unsupported features when polyfills are detected",
      );
    } catch (error) {
      assert.fail("Should not throw when polyfills are detected");
    }
  });

  it("should detect polyfill patterns in code", () => {
    const code = `
        if (!Array.prototype.toSorted) {
          Array.prototype.toSorted = function() {
            return [...this].sort();
          };
        }

        const arr = [3, 1, 2];
        const sorted = arr.toSorted();
      `;

    const options = { checkForPolyfills: true, ast: parse(code, "script") };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, new Set(), options);
      assert.strictEqual(
        unsupportedFeatures.length,
        0,
        "Should have no unsupported features when polyfills are detected",
      );
    } catch (error) {
      assert.fail("Should not throw when polyfills are detected");
    }
  });

  it("should detect core-js polyfills via require (#389)", () => {
    const code = `
        require('core-js/modules/es.array.to-sorted');

        const arr = [3, 1, 2];
        const sorted = arr.toSorted();
      `;

    const options = { checkForPolyfills: true, ast: parse(code, "script") };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, new Set(), options);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw when polyfills are detected via require");
    }
  });

  it("should detect core-js polyfills via bare import (#389)", () => {
    const code = `
        import "core-js/modules/es.array.to-sorted";
        const sorted = [3, 1, 2].toSorted();
      `;

    const options = { checkForPolyfills: true, ast: parse(code, "module") };

    try {
      detectFeatures(code, 8, new Set(), options);
    } catch (error) {
      assert.fail("Should not throw when polyfills are detected via bare import");
    }
  });
});

describe("detectFeatures / Module handling", () => {
  it("should parse ES modules correctly", () => {
    const code = `
        import { foo } from './foo.js';
        export const bar = 1;
      `;

    const { foundFeatures } = detectFeatures(code, 6, new Set(), {
      ast: parse(code, "module"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some features in ES modules");
  });
});

describe("detectFeatures / ignorePolyfillable option (#390)", () => {
  const rawJSONCode = 'Iterator.from([]); JSON.isRawJSON(JSON.rawJSON("1"));';

  it("should report Iterator and raw JSON APIs without ignoring polyfills (#444)", () => {
    const ast = parse(rawJSONCode, "script");
    assert.throws(() => detectFeatures(rawJSONCode, 8, new Set(), { ast }), {
      features: ["IteratorFrom", "JSONRawJSON", "JSONIsRawJSON", "Iterator"],
    });
  });

  [true, "core-js"].forEach((ignorePolyfillable) => {
    it(`should ignore Iterator and raw JSON APIs with ${ignorePolyfillable} (#444)`, () => {
      const ast = parse(rawJSONCode, "script");
      const options = { ast, ignorePolyfillable };
      assert.doesNotThrow(() => detectFeatures(rawJSONCode, 8, new Set(), options));
    });

    it(`should still reject BigInt alongside ignored APIs with ${ignorePolyfillable}`, () => {
      const code = `${rawJSONCode} 0n;`;
      const ast = parse(code, "script");
      const options = { ast, ignorePolyfillable };
      assert.throws(() => detectFeatures(code, 8, new Set(), options), {
        features: ["BigInt"],
      });
    });
  });

  it("should not throw for polyfillable features when ignorePolyfillable is set", () => {
    const code = `
        const sorted = [3, 1, 2].toSorted();
        const reversed = [1, 2].toReversed();
      `;

    const options = { ast: parse(code, "script"), ignorePolyfillable: true };

    try {
      detectFeatures(code, 8, new Set(), options);
    } catch (error) {
      assert.fail("Should not throw for polyfillable features with ignorePolyfillable");
    }
  });

  it("should still throw for non-polyfillable features when ignorePolyfillable is set", () => {
    const code = `const x = 0n;`;

    const options = { ast: parse(code, "script"), ignorePolyfillable: true };

    assert.throws(() => {
      detectFeatures(code, 8, new Set(), options);
    });
  });

  it("should filter only core-js polyfillable features with ignorePolyfillable=core-js", () => {
    const code = `const sorted = [3, 1, 2].toSorted();`;

    const options = { ast: parse(code, "script"), ignorePolyfillable: "core-js" };

    try {
      detectFeatures(code, 8, new Set(), options);
    } catch (error) {
      assert.fail("Should not throw for core-js polyfillable features");
    }
  });
});

describe("detectFeatures / Feature detection", () => {
  it("should not confuse console.group with groupBy methods", () => {
    const code = `
        console.group('Test Group');
        console.log('Inside group');
        console.groupEnd();
      `;

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 13, new Set(), {
        ast: parse(code, "script"),
      });
      assert.strictEqual(
        unsupportedFeatures.length,
        0,
        "console.group should not be detected as any groupBy feature",
      );
      assert(
        !foundFeatures.ObjectGroupBy,
        "ObjectGroupBy should not be detected for console.group",
      );
      assert(!foundFeatures.MapGroupBy, "MapGroupBy should not be detected for console.group");
      assert(
        !foundFeatures.ArrayPrototypeGroup,
        "ArrayPrototypeGroup should not be detected for console.group",
      );
    } catch (error) {
      assert.fail(`Should not throw for console.group in ES2022: ${error.message}`);
    }
  });

  it("should have superseded Array.prototype.group methods in feature list", () => {
    const { ES_FEATURES } = require("../../../lib/constants");

    assert(ES_FEATURES.ArrayPrototypeGroup, "ArrayPrototypeGroup should exist in ES_FEATURES");
    assert(
      ES_FEATURES.ArrayPrototypeGroup.superseded === true,
      "ArrayPrototypeGroup should be marked as superseded",
    );
    assert(
      ES_FEATURES.ArrayPrototypeGroup.supersededBy === "ObjectGroupBy",
      "ArrayPrototypeGroup should reference ObjectGroupBy as replacement",
    );

    assert(
      ES_FEATURES.ArrayPrototypeGroupToMap,
      "ArrayPrototypeGroupToMap should exist in ES_FEATURES",
    );
    assert(
      ES_FEATURES.ArrayPrototypeGroupToMap.superseded === true,
      "ArrayPrototypeGroupToMap should be marked as superseded",
    );
    assert(
      ES_FEATURES.ArrayPrototypeGroupToMap.supersededBy === "MapGroupBy",
      "ArrayPrototypeGroupToMap should reference MapGroupBy as replacement",
    );
  });

  it("should detect ES2020 features", () => {
    const code = `
        const obj = {
          prop: 1,
          method() {
            return this.prop;
          }
        };

        const value = obj?.prop;
        const nullish = null ?? 'default';
      `;
    const { foundFeatures } = detectFeatures(code, 2020, new Set(), {
      ast: parse(code, "script"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2020 features");
  });

  it("should detect ES2021 features", () => {
    const code = `
        const str = 'hello';
        const replaced = str.replaceAll('l', 'x');
      `;
    const { foundFeatures } = detectFeatures(code, 2021, new Set(), {
      ast: parse(code, "script"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2021 features");
  });

  it("should detect ES2022 features", () => {
    const code = `
        // Class with private fields (ES2022)
        class MyClass {
          #privateField = 1;

          getPrivate() {
            return this.#privateField;
          }
        }

        // Class fields (ES2022)
        class AnotherClass {
          publicField = 42;
          static staticField = 'static';
        }

        // Object.hasOwn (ES2022)
        function testHasOwn(obj, prop) {
          return Object.hasOwn(obj, prop);
        }

        // Error cause (ES2022)
        function testErrorCause() {
          try {
            throw new Error('Failed', { cause: 'Network error' });
          } catch (e) {
            return e.cause;
          }
        }
      `;

    const { foundFeatures } = detectFeatures(code, 2022, new Set(), {
      ast: parse(code, "script"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2022 features");
  });

  it("should detect ES2024 (ES15) features", () => {
    const code = `
        const str = "test";
        str.isWellFormed();
        str.toWellFormed();

        const { promise, resolve, reject } = Promise.withResolvers();

        const items = [{ type: 'a' }, { type: 'b' }];
        const grouped = Object.groupBy(items, item => item.type);
        const groupedMap = Map.groupBy(items, item => item.type);

        const sab = new SharedArrayBuffer(16);
        const int32 = new Int32Array(sab);
        Atomics.waitAsync(int32, 0, 0);
      `;

    const { foundFeatures } = detectFeatures(code, 2024, new Set(), {
      ast: parse(code, "script"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2024 features");
  });

  it("should allow ArrayBuffer transfer in ES2024", () => {
    const code = "buffer.transfer(8); buffer.transferToFixedLength(8);";

    try {
      detectFeatures(code, 15, new Set(), { ast: parse(code, "script") });
    } catch (error) {
      assert.fail("Should not throw for ArrayBuffer transfer in ES2024");
    }
  });

  it("should reject ArrayBuffer transfer before ES2024", () => {
    const code = "buffer.transfer(8);";

    assert.throws(
      () => detectFeatures(code, 14, new Set(), { ast: parse(code, "script") }),
      (error) => error.features.includes("ArrayBufferTransfer"),
    );
  });

  it("should detect ES2025 (ES16) features", () => {
    const code = `
        Promise.try(() => Math.random());
        new Intl.DurationFormat("en");

        const regex = /(?<year>\\d{4})-\\d{2}|(?<year>\\d{4})\\/\\d{2}/;

        const set1 = new Set([1, 2, 3]);
        const set2 = new Set([3, 4, 5]);
        set1.union(set2);
        set1.intersection(set2);
        set1.difference(set2);
        set1.symmetricDifference(set2);
        set1.isSubsetOf(set2);
        set1.isSupersetOf(set2);
        set1.isDisjointFrom(set2);

        const float16 = new Float16Array([1.5, 2.5]);
        const escaped = RegExp.escape("test");
      `;

    const { foundFeatures } = detectFeatures(code, 2025, new Set(), {
      ast: parse(code, "script"),
    });
    assert.strictEqual(foundFeatures.DuplicateNamedCaptureGroups, true);
  });

  it("should allow Intl.DurationFormat in ES2025", () => {
    const code = 'new Intl.DurationFormat("en");';
    const ast = parse(code, "script");
    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 16, new Set(), {
      ast,
    });

    assert.strictEqual(foundFeatures.IntlDurationFormat, true);
    assert.deepStrictEqual(unsupportedFeatures, []);
  });

  it("should reject Intl.DurationFormat before ES2025", () => {
    const code = 'new Intl.DurationFormat("en");';
    const ast = parse(code, "script");

    assert.throws(() => detectFeatures(code, 15, new Set(), { ast }), {
      features: ["IntlDurationFormat"],
    });
  });

  it("should detect ES2026 (ES17) features", () => {
    const code = `
        const cache = new Map();
        const registry = new WeakMap();
        cache.getOrInsert(key, value);
        registry.getOrInsertComputed(key, () => value);
        Iterator.concat(first, second);
        JSON.rawJSON("1");
        JSON.isRawJSON(value);
        Math.sumPrecise(values);
        Uint8Array.fromBase64(text);
        Uint8Array.fromHex(text);
        const bytes = new Uint8Array(1);
        bytes.toBase64();
        bytes.toHex();
        bytes.setFromBase64(text);
        bytes.setFromHex(text);
      `;

    const { foundFeatures } = detectFeatures(code, 17, new Set(), {
      ast: parse(code, "script"),
    });
    assert.strictEqual(foundFeatures.MapGetOrInsert, true);
    assert.strictEqual(foundFeatures.MapGetOrInsertComputed, true);
    assert.strictEqual(foundFeatures.IteratorConcat, true);
    assert.strictEqual(foundFeatures.JSONRawJSON, true);
    assert.strictEqual(foundFeatures.JSONIsRawJSON, true);
    assert.strictEqual(foundFeatures.MathSumPrecise, true);
    assert.strictEqual(foundFeatures.Uint8ArrayFromBase64, true);
    assert.strictEqual(foundFeatures.Uint8ArrayFromHex, true);
    assert.strictEqual(foundFeatures.Uint8ArrayToBase64, true);
    assert.strictEqual(foundFeatures.Uint8ArrayToHex, true);
    assert.strictEqual(foundFeatures.Uint8ArraySetFromBase64, true);
    assert.strictEqual(foundFeatures.Uint8ArraySetFromHex, true);
  });
});

const mockLogger = createSilentLogger();

const testFeatureMap = {
  "Array.prototype.toSorted": [
    /\bArray\.prototype\.toSorted\s*=/,
    /['"]core-js\/modules\/es\.array\.to-sorted['"]/,
  ],
  "Object.hasOwn": [/\bObject\.hasOwn\s*=/, /['"]core-js\/modules\/es\.object\.has-own['"]/],
  Promise: [/\bPromise\s*=/, /['"]core-js\/modules\/es\.promise['"]/, /['"]es6-promise(\/.*)?['"]/],
  "Object.assign": [
    /\bObject\.assign\s*=/,
    /['"]core-js\/modules\/es\.object\.assign['"]/,
    /['"]object-assign['"]/,
  ],
};

describe("Polyfill Detection / detectPolyfills", () => {
  it("should detect core-js polyfills via import", () => {
    const code = `
        import 'core-js/modules/es.array.to-sorted';
        import 'core-js/modules/es.object.has-own';
      `;
    const polyfills = detectPolyfills(code, mockLogger, testFeatureMap);
    assert.strictEqual(
      polyfills.has("Array.prototype.toSorted"),
      true,
      "Should detect Array.prototype.toSorted polyfill",
    );
    assert.strictEqual(
      polyfills.has("Object.hasOwn"),
      true,
      "Should detect Object.hasOwn polyfill",
    );
  });

  it("should detect manual polyfill definitions", () => {
    const code = `
        if (!Array.prototype.toSorted) {
          Array.prototype.toSorted = function() { return [...this].sort(); };
        }
      `;
    const polyfills = detectPolyfills(code, mockLogger, testFeatureMap);
    assert.strictEqual(
      polyfills.has("Array.prototype.toSorted"),
      true,
      "Should detect manual Array.prototype.toSorted polyfill",
    );
  });

  it("should not detect any polyfills in regular code", () => {
    const code = "var arr = [3, 1, 2]; var sorted = arr.slice().sort();";
    const polyfills = detectPolyfills(code, mockLogger);
    assert.strictEqual(polyfills.size, 0, "Should not detect any polyfills in regular code");
  });

  it("should detect core-js polyfills via require", () => {
    const code = `const promise = require('core-js/modules/es.promise');`;
    const polyfills = detectPolyfills(code, mockLogger, testFeatureMap);
    assert.strictEqual(
      polyfills.has("Promise"),
      true,
      "Should detect Promise polyfill via require",
    );
  });

  it("should detect other polyfill libraries like es6-promise", () => {
    const code = `import 'es6-promise/auto';`;
    const polyfills = detectPolyfills(code, mockLogger, testFeatureMap);
    assert.strictEqual(polyfills.has("Promise"), true, "Should detect es6-promise library");
  });

  it("should handle empty or null code inputs gracefully", () => {
    assert.strictEqual(
      detectPolyfills("", mockLogger).size,
      0,
      "Should return an empty set for an empty string",
    );
    assert.strictEqual(
      detectPolyfills(null, mockLogger).size,
      0,
      "Should return an empty set for null input",
    );
    assert.strictEqual(
      detectPolyfills(undefined, mockLogger).size,
      0,
      "Should return an empty set for undefined input",
    );
  });

  it("should handle a missing feature map gracefully", () => {
    const code = `import 'core-js/modules/es.array.to-sorted';`;
    assert.strictEqual(
      detectPolyfills(code, mockLogger, null).size,
      0,
      "Should return an empty set for null map",
    );
  });

  it("should not get a false positive from code comments", () => {
    const code = `// This code needs Object.assign to be polyfilled.`;
    const polyfills = detectPolyfills(code, mockLogger, testFeatureMap);
    assert.strictEqual(polyfills.size, 0, "Should not detect polyfills from comments");
  });

  it("should call the logger with detected polyfills when provided", () => {
    const code = `import 'core-js/modules/es.object.has-own';`;
    let loggedMessage = "";
    const spyLogger = {
      isLevelEnabled: () => true,
      debug: (message) => {
        loggedMessage = message;
      },
    };

    detectPolyfills(code, spyLogger, testFeatureMap);
    assert.strictEqual(loggedMessage, "ES-Check: Detected polyfills: Object.hasOwn");
  });

  it('should call the logger with a "no polyfills" message when none are found', () => {
    const code = `const x = 1;`;
    let loggedMessage = "";
    const spyLogger = {
      isLevelEnabled: () => true,
      debug: (message) => {
        loggedMessage = message;
      },
    };

    detectPolyfills(code, spyLogger, testFeatureMap);
    assert.strictEqual(loggedMessage, "ES-Check: No polyfills detected.");
  });

  it("should not call the logger if the debug level is not enabled", () => {
    const code = `import 'core-js/modules/es.object.has-own';`;
    let wasCalled = false;
    const spyLogger = {
      isLevelEnabled: () => false,
      debug: () => {
        wasCalled = true;
      },
    };

    detectPolyfills(code, spyLogger, testFeatureMap);
    assert.strictEqual(wasCalled, false, "Logger should not be called when debug is disabled");
  });
});

describe("Polyfill Detection / filterPolyfilled", () => {
  it("should filter out polyfilled features", () => {
    const unsupportedFeatures = ["Array.prototype.toSorted", "Object.hasOwn", "Promise"];
    const polyfills = new Set(["Array.prototype.toSorted", "Object.hasOwn"]);
    const filtered = filterPolyfilled(unsupportedFeatures, polyfills);
    assert.deepStrictEqual(filtered, ["Promise"]);
  });

  it("should return all features if no polyfills are provided", () => {
    const unsupportedFeatures = ["Array.prototype.toSorted", "Object.hasOwn"];
    const polyfills = new Set();
    const filtered = filterPolyfilled(unsupportedFeatures, polyfills);
    assert.deepStrictEqual(filtered, unsupportedFeatures);
  });

  it("should handle an empty list of unsupported features", () => {
    const unsupportedFeatures = [];
    const polyfills = new Set(["Array.prototype.toSorted"]);
    const filtered = filterPolyfilled(unsupportedFeatures, polyfills);
    assert.deepStrictEqual(filtered, []);
  });

  it("should return an empty array if all features are polyfilled", () => {
    const unsupportedFeatures = ["Array.prototype.toSorted", "Object.hasOwn"];
    const polyfills = new Set(["Array.prototype.toSorted", "Object.hasOwn"]);
    const filtered = filterPolyfilled(unsupportedFeatures, polyfills);
    assert.deepStrictEqual(filtered, []);
  });

  it("should handle null or undefined polyfills set gracefully", () => {
    const unsupportedFeatures = ["Array.prototype.toSorted", "Object.hasOwn"];
    const filteredWithNull = filterPolyfilled(unsupportedFeatures, null);
    assert.deepStrictEqual(filteredWithNull, unsupportedFeatures);

    const filteredWithUndefined = filterPolyfilled(unsupportedFeatures, undefined);
    assert.deepStrictEqual(filteredWithUndefined, unsupportedFeatures);
  });
});

test("should return all features when ignorePolyfillable is falsy", () => {
  const features = ["ArrayToSorted", "BigInt", "ArrayWith"];

  assert.deepStrictEqual(filterPolyfillableFeatures(features, null), features);
  assert.deepStrictEqual(filterPolyfillableFeatures(features, undefined), features);
  assert.deepStrictEqual(filterPolyfillableFeatures(features, false), features);
  assert.deepStrictEqual(filterPolyfillableFeatures(features, ""), features);
});

test("should filter out core-js polyfillable features", () => {
  const features = ["ArrayToSorted", "BigInt", "ArrayWith", "OptionalChaining"];
  const result = filterPolyfillableFeatures(features, "core-js");

  assert.strictEqual(result.includes("BigInt"), true);
  assert.strictEqual(result.includes("OptionalChaining"), true);
  assert.strictEqual(result.includes("ArrayToSorted"), false);
  assert.strictEqual(result.includes("ArrayWith"), false);
});

test("should filter out all polyfillable features when no library specified", () => {
  const features = ["ArrayToSorted", "BigInt", "ArrayWith"];
  const result = filterPolyfillableFeatures(features, true);

  assert.strictEqual(result.includes("BigInt"), true);
  assert.strictEqual(result.includes("ArrayToSorted"), false);
  assert.strictEqual(result.includes("ArrayWith"), false);
});

test("should handle empty features array", () => {
  const result = filterPolyfillableFeatures([], "core-js");
  assert.deepStrictEqual(result, []);
});

test("should be case insensitive for library names", () => {
  const features = ["ArrayToSorted", "BigInt"];
  const result1 = filterPolyfillableFeatures(features, "CORE-JS");
  const result2 = filterPolyfillableFeatures(features, "core-js");

  assert.deepStrictEqual(result1, result2);
});

const debugLogger = { debug: () => {}, isLevelEnabled: () => true };

test("should detect Array.toSorted from core-js/actual", () => {
  const code = `import toSorted from 'core-js/actual/array/to-sorted';`;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToSorted"), true);
  assert.strictEqual(polyfills.has("Array.prototype.toSorted"), true);
});

test("should detect Array.toReversed from core-js/stable", () => {
  const code = `require('core-js/stable/array/to-reversed');`;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToReversed"), true);
});

test("should detect Array.with from core-js patterns", () => {
  const code = `const withPolyfill = require('core-js/stable/array/with');`;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayWith"), true);
});

test("should detect toSorted in bundled code", () => {
  const code = `
    // Webpack bundled core-js
    var coreJsToSorted = __webpack_require__(/*! core-js/modules/es.array.to-sorted */ 1234);
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToSorted"), true);
});

test("should detect generic core-js toReversed patterns", () => {
  const code = `
    // Generic bundled pattern
    if (typeof toReversed === 'undefined' && core_js_modules_toReversed) {
      // polyfill setup
    }
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToReversed"), true);
});

test("should detect with method patterns", () => {
  const code = `
    // Minified core-js pattern
    core_js_array_with && (Array.prototype.with = core_js_array_with);
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayWith"), true);
});

test("should detect multiple polyfills in same code", () => {
  const code = `
    import 'core-js/actual/array/to-sorted';
    require('core-js/stable/array/to-reversed');
    const withMethod = core_js_array_with;
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToSorted"), true);
  assert.strictEqual(polyfills.has("ArrayToReversed"), true);
  assert.strictEqual(polyfills.has("ArrayWith"), true);
});

test("should not detect false positives in comments", () => {
  const code = `
    // This is about some feature but not a polyfill
    /* Some comment about generic functionality */
    console.log("This code has no polyfills");
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.size, 0);
});

test("should detect webpack-style bundled patterns", () => {
  const code = `
    import 'core-js/modules/es.array.to-sorted';
    require('core-js/stable/array/with');
  `;
  const polyfills = detectPolyfills(code, debugLogger);

  assert.strictEqual(polyfills.has("ArrayToSorted"), true);
  assert.strictEqual(polyfills.has("ArrayWith"), true);
});

test("Temporal, Atomics.pause and Date conversion remain outside the core-js allowlist", () => {
  const ignored = getPolyfillableFeatures("core-js");
  ["Temporal", "AtomicsPause", "DateToTemporalInstant"].forEach((feature) => {
    assert.equal(ignored.has(feature), false);
  });
});

describe("detectInstalledPropertiesFromAST()", () => {
  const installed = (code) => Array.from(detectInstalledPropertiesFromAST(parse(code)));

  it("should record properties installed with Object.defineProperty", () => {
    const code = 'Array.prototype.at||Object.defineProperty(Array.prototype,"at",{value(){}});';
    assert.deepStrictEqual(installed(code), ["Array.prototype.at"]);
  });

  it("should record properties installed by assignment", () => {
    const code = "if (!Object.fromEntries) Object.fromEntries = function () {};";
    assert.deepStrictEqual(installed(code), ["Object.fromEntries"]);
  });

  it("should ignore computed keys and non-member targets", () => {
    const code =
      "Object.defineProperty(Array.prototype, name, {}); Array.prototype[name] = f; at = f;";
    assert.deepStrictEqual(installed(code), []);
  });

  it("should record literal computed member paths", () => {
    const code =
      'Array["prototype"]["at"] = function () {}; Object["defineProperty"](Object, "fromEntries", { value() {} });';
    assert.deepStrictEqual(installed(code), ["Array.prototype.at", "Object.fromEntries"]);
  });

  [
    "function install(Array) { Array.prototype.at = f; }",
    "function install() { Array.prototype.at = f; var Array; }",
    "{ Array.prototype.at = f; let Array; }",
    "try {} catch (Array) { Array.prototype.at = f; }",
    "for (let Array of arrays) { Array.prototype.at = f; }",
    "switch (x) { case 0: let Array; case 1: Array.prototype.at = f; }",
    "const C = class Array { method() { Array.prototype.at = f; } };",
    'import Array from "local"; Array.prototype.at = f;',
    'function install(Object) { Object.defineProperty(Array.prototype, "at", { value: f }); }',
    'Array["prototype.at"] = f;',
    'Object.defineProperty(Array, "prototype.at", { value: f });',
  ].forEach((code) => {
    it(`should ignore shadowed or ambiguous installs: ${code}`, () => {
      assert.deepStrictEqual(installed(code), []);
    });
  });

  it("should preserve global installs after an unrelated function declaration", () => {
    const code = "function local(Array) {} Array.prototype.at = function () {};";
    assert.deepStrictEqual(installed(code), ["Array.prototype.at"]);
  });

  [
    "{}",
    "{ enumerable: false }",
    "{ value: undefined }",
    "{ value: null }",
    "{ value() {}, value: null }",
    "{ value() {}, ...other }",
    "{ get value() { return undefined; } }",
  ].forEach((descriptor) => {
    it(`should reject descriptors without a definite implementation: ${descriptor}`, () => {
      const code = `Object.defineProperty(Array.prototype, "at", ${descriptor});`;
      assert.deepStrictEqual(installed(code), []);
    });
  });

  ["{ value: function () {} }", "{ 'value': () => {} }", '{ ["value"]() {} }'].forEach(
    (descriptor) => {
      it(`should accept inline descriptor implementations: ${descriptor}`, () => {
        const code = `Object.defineProperty(Array.prototype, "at", ${descriptor});`;
        assert.deepStrictEqual(installed(code), ["Array.prototype.at"]);
      });
    },
  );
});

test("syntax-only traversal finds nested declarations without classifying APIs", () => {
  const code =
    "async function f() { using a = acquire(); await using b = acquire(); Temporal.Now.instant(); }";
  const found = detectResourceManagementFromAST(parse(code, "module", 2027));
  assert.deepEqual(found, new Set(["UsingDeclarations", "AwaitUsingDeclarations"]));
  assert.deepEqual(
    detectResourceManagementFromAST(parse("const text = 'using a = acquire();';", "module", 2027)),
    new Set(),
  );
});

describe("AST-based feature detection", () => {
  const cases = [
    ["ObjectSpread", 9, "var copy = {...source};", true],
    ["ObjectSpread", 9, "var copy = {value: source};", false],
    ["ObjectSpread", 9, "var copy = [...source];", false],
    ["AsyncIteration", 9, "async function f(xs) { for await (var x of xs) {} }", true],
    ["AsyncIteration", 9, "async function f(xs) { for (var x of xs) {} }", false],
    ["NumericSeparators", 12, "1_000;", true],
    ["NumericSeparators", 12, "0xFF_FFn;", true],
    ["NumericSeparators", 12, "1000; 1000n;", false],
    ["NumericSeparators", 12, '"1_000"; /1_000/;', false],
    ["RegExpUnicodeSetFlag", 15, "/[a-z]/v;", true],
    ["RegExpUnicodeSetFlag", 15, "/[a-z]/u;", false],
    ["RegExpUnicodeSetFlag", 15, '"/[a-z]/v";', false],
    ["DuplicateNamedCaptureGroups", 16, "/(?<x>a)|(?<x>b)/;", true],
    ["DuplicateNamedCaptureGroups", 16, String.raw`/(?<x>a)|(?<\u0078>b)/;`, true],
    ["DuplicateNamedCaptureGroups", 16, "/(?<x>a)|(?<y>b)/;", false],
    ["DuplicateNamedCaptureGroups", 16, "/(?<x>a)/; /(?<x>b)/;", false],
    ["DuplicateNamedCaptureGroups", 16, "/(?<=a)(?<!b)(?<x>c)[(?<x>)]/;", false],
    ["DuplicateNamedCaptureGroups", 16, String.raw`/\(?<x>(?<x>a)/;`, false],
    ["DuplicateNamedCaptureGroups", 16, '"/(?<x>a)|(?<x>b)/";', false],
    ["ArrayFromAsync", 17, 'Array["fromAsync"]([]);', true],
    ["ArrayFromAsync", 17, 'Array?.["fromAsync"]([]);', true],
    ["ArrayFromAsync", 17, 'const fromAsync = "from"; Array[fromAsync]([]);', false],
    ["ArrayFromAsync", 17, 'function f(Array) { Array["fromAsync"]([]); }', false],
    ["ArrayFromAsync", 17, "try { throw {}; } catch ({value = Array.fromAsync([])}) {}", true],
    ["ArrayFromAsync", 17, "try { throw {}; } catch ({[Array.fromAsync([])]: value}) {}", true],
    ["ArrayFromAsync", 17, "try { throw {}; } catch ({Array}) { Array.fromAsync([]); }", false],
    ["ArrayFromAsync", 17, "tag`${Array.fromAsync([])}`;", true],
    ["ArrayFromAsync", 17, "Array.fromAsync([])``;", true],
    ["ArrayFromAsync", 17, "tag`Array.fromAsync([])`;", false],
    ["MathSumPrecise", 17, 'Math["sumPrecise"]([]);', true],
    ["MathSumPrecise", 17, 'const sumPrecise = "max"; Math[sumPrecise](1, 2);', false],
    ["IntlDurationFormat", 16, 'new Intl["DurationFormat"]("en");', true],
    ["IntlDurationFormat", 16, 'function f(Intl) { new Intl["DurationFormat"]("en"); }', false],
  ];

  cases.forEach(([feature, minVersion, code, expected]) => {
    it(`${feature}: ${code}`, () => {
      const ast = parse(code, "script");
      const options = { ast };
      const result = detectFeatures(code, minVersion, new Set(), options);
      assert.strictEqual(result.foundFeatures[feature], expected);
      const checkEarlier = () => detectFeatures(code, minVersion - 1, new Set(), options);
      if (expected) assert.throws(checkEarlier, { features: [feature] });
      else assert.deepStrictEqual(checkEarlier().unsupportedFeatures, []);
      const ignored = detectFeatures(code, minVersion - 1, new Set([feature]), options);
      assert.deepStrictEqual(ignored.unsupportedFeatures, []);
    });
  });

  it("should not detect ExponentOperator for ** inside string literals", () => {
    const code = 'var str = "This is a **bold** text";';
    const ast = acorn.parse(code, { ecmaVersion: 5 });

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
      ast,
    });

    assert.strictEqual(
      foundFeatures.ExponentOperator,
      false,
      "Should not detect ** in strings as ExponentOperator",
    );
    assert.strictEqual(unsupportedFeatures.length, 0, "Should have no unsupported features");
  });

  it("should not detect NumericSeparators for underscores inside string literals", () => {
    const code = 'var str = "image-froth_1426534_7KYhd4UUl";';
    const ast = acorn.parse(code, { ecmaVersion: 5 });

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
      ast,
    });

    assert.strictEqual(
      foundFeatures.NumericSeparators,
      false,
      "Should not detect underscores in strings as NumericSeparators",
    );
    assert.strictEqual(unsupportedFeatures.length, 0, "Should have no unsupported features");
  });

  it("should not detect OptionalChaining for ternary operators with decimal values", () => {
    const code = "var value = e.isRemovedItem ? 0.35 : 1;";
    const ast = acorn.parse(code, { ecmaVersion: 5 });

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
      ast,
    });

    assert.strictEqual(
      foundFeatures.OptionalChaining,
      false,
      "Should not detect ?. in ternary as OptionalChaining",
    );
    assert.strictEqual(unsupportedFeatures.length, 0, "Should have no unsupported features");
  });

  it("should correctly ignore feature-like patterns in strings and literals", () => {
    const code = `
      var a = "image_123_456";
      var b = "**markdown**";
      var c = obj.prop ? 0.5 : 1;
    `;
    const ast = acorn.parse(code, { ecmaVersion: 5 });

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, new Set(), {
      ast,
    });

    assert.strictEqual(foundFeatures.ExponentOperator, false);
    assert.strictEqual(foundFeatures.NumericSeparators, false);
    assert.strictEqual(foundFeatures.OptionalChaining, false);
    assert.strictEqual(unsupportedFeatures.length, 0, "Should have no unsupported features");
  });
});

function checkBrowserFeatures(code, browserslistQuery) {
  const options = { browserslistQuery };
  const ecmaVersion = getESVersionFromBrowserslist(options);
  const targetBrowsers = getTargetBrowsers(options);
  const ast = parse(code, "script", 2026);
  return detectFeatures(code, ecmaVersion, new Set(), { ast, targetBrowsers });
}

const hasOwnCode = 'Object.hasOwn({}, "a");';

const IOS_15_0 = [{ name: "safari_ios", version: "15.0" }];

const IOS_15_4 = [{ name: "safari_ios", version: "15.4" }];

[
  ['import data from "x" with {type: "json"};', "ImportAttributes", "122", "123"],
  ['import("x", {});', "ImportOptions", "90", "91"],
  ["/(?i:pattern)/;", "RegExpModifiers", "124", "125"],
].forEach(([code, feature, before, added]) => {
  test(`${feature} respects browser support boundaries`, () => {
    const ast = acorn.parse(code, { ecmaVersion: 2025, sourceType: "module" });
    const targetBrowsers = [{ name: "chrome", version: before }];
    assert.throws(
      () => detectFeatures(code, 16, new Set(), { ast, targetBrowsers }),
      (error) => {
        assert.deepStrictEqual(error.features, [feature]);
        assert.deepStrictEqual(error.browserDetails[feature], [
          { name: "chrome", version: before, requiredVersion: added },
        ]);
        return true;
      },
    );
    const supported = [{ name: "chrome", version: added }];
    const result = detectFeatures(code, 16, new Set(), {
      ast,
      targetBrowsers: supported,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });
});

test("should reject partial browser implementations and accept full support", () => {
  const code = "let value = 1;";
  const ast = parse(code, "script", 2026);
  const partialTarget = [{ name: "chrome", version: "48" }];
  const fullTarget = [{ name: "chrome", version: "49" }];
  assert.throws(
    () => detectFeatures(code, 6, new Set(), { ast, targetBrowsers: partialTarget }),
    (error) => {
      assert.deepStrictEqual(error.features, ["let"]);
      assert.deepStrictEqual(error.browserDetails.let, [
        { name: "chrome", version: "48", requiredVersion: "49" },
      ]);
      return true;
    },
  );
  const result = detectFeatures(code, 6, new Set(), { ast, targetBrowsers: fullTarget });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("should report features unsupported by a target browser even when the ES version allows them", () => {
  assert.throws(
    () =>
      detectFeatures(hasOwnCode, 13, new Set(), {
        ast: parse(hasOwnCode, "script", 2026),
        targetBrowsers: IOS_15_0,
      }),
    (error) => {
      assert.strictEqual(error.type, "ES-Check");
      assert.deepStrictEqual(error.features, ["ObjectHasOwn"]);
      assert.deepStrictEqual(error.browserDetails.ObjectHasOwn, [
        { name: "safari_ios", version: "15.0", requiredVersion: "15.4" },
      ]);
      assert.match(error.message, /ObjectHasOwn \(safari_ios 15\.0 requires 15\.4\)/);
      assert.match(error.message, /not supported by the target browsers/);
      return true;
    },
  );
});

test("should pass when every target browser supports the feature", () => {
  const result = detectFeatures(hasOwnCode, 13, new Set(), {
    ast: parse(hasOwnCode, "script", 2026),
    targetBrowsers: IOS_15_4,
  });

  assert.deepStrictEqual(result.unsupportedFeatures, []);
  assert.deepStrictEqual(result.browserDetails, {});
});

test("should keep the ES version check when no target browsers are given", () => {
  const result = detectFeatures(hasOwnCode, 13, new Set(), {
    ast: parse(hasOwnCode, "script", 2026),
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);

  assert.throws(
    () =>
      detectFeatures(hasOwnCode, 12, new Set(), {
        ast: parse(hasOwnCode, "script", 2026),
      }),
    (error) => {
      assert.deepStrictEqual(error.features, ["ObjectHasOwn"]);
      assert.doesNotMatch(error.message, /target browsers/);
      return true;
    },
  );
});

test("should respect the ignore list for browser-unsupported features", () => {
  const result = detectFeatures(hasOwnCode, 13, new Set(["ObjectHasOwn"]), {
    ast: parse(hasOwnCode, "script", 2026),
    targetBrowsers: IOS_15_0,
  });

  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("should respect ignorePolyfillable for browser-unsupported features", () => {
  const result = detectFeatures(hasOwnCode, 13, new Set(), {
    ast: parse(hasOwnCode, "script", 2026),
    targetBrowsers: IOS_15_0,
    ignorePolyfillable: "core-js",
  });

  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("should respect detected polyfills for browser-unsupported features", () => {
  const code = 'require("core-js/actual/object/has-own");' + hasOwnCode;
  const result = detectFeatures(code, 13, new Set(), {
    ast: parse(code, "script", 2026),
    targetBrowsers: IOS_15_0,
    checkForPolyfills: true,
  });

  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

const CHROME_63 = [{ name: "chrome", version: "63" }];

[
  "Array.at = function () {};",
  'Object.defineProperty(Array, "at", { value() {} });',
  "function install(Array) { Array.prototype.at = function () {}; }",
  "{ const Array = { prototype: {} }; Array.prototype.at = function () {}; }",
  'function install(Object) { Object.defineProperty(Array.prototype, "at", { value() {} }); }',
  'Array["prototype.at"] = function () {};',
  'Object.defineProperty(Array, "prototype.at", { value() {} });',
  "function install() { Array.prototype.at = function () {}; }",
  'Object.defineProperty(Array.prototype, "at", { enumerable: false });',
  'Object.defineProperty(Array.prototype, "at", { value: undefined });',
  'Object.defineProperty(Array.prototype, "at", { value: null });',
  "Array.prototype.at = null;",
  "if (false) Array.prototype.at = function () {};",
  "if (enabled) Array.prototype.at = function () {};",
  "if (!String.prototype.at) Array.prototype.at = function () {};",
  "const installer = () => { Array.prototype.at = function () {}; };",
  'Object.defineProperty(Array.prototype, "at", { value() {}, enumerable: useAt() });',
].forEach((install) => {
  test(`checkForPolyfills should reject an unrelated install: ${install}`, () => {
    const code = `${install}[1].at(-1);`;
    assert.throws(
      () =>
        detectFeatures(code, 9, new Set(), {
          ast: parse(code, "script", 2026),
          checkForPolyfills: true,
        }),
      (error) => error.features.includes("ArrayPrototypeAt"),
    );
  });
});

test("a later install should not hide an earlier call", () => {
  const code = "[1].at(-1); Array.prototype.at = function () {};";
  assert.throws(
    () =>
      detectFeatures(code, 9, new Set(), {
        ast: parse(code, "script", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("ArrayPrototypeAt"),
  );
});

["getOrInsert", "getOrInsertComputed"].forEach((method) => {
  test(`a Map ${method} install should not hide an unpatched WeakMap`, () => {
    const code = `Map.prototype.${method} = function () {}; new WeakMap().${method}({}, () => 1);`;
    assert.throws(
      () =>
        detectFeatures(code, 16, new Set(), {
          ast: parse(code, "script", 2026),
          checkForPolyfills: true,
        }),
      (error) => error.features.some((feature) => feature.startsWith("MapGetOrInsert")),
    );
  });

  test(`matching Map and WeakMap ${method} installs should pass`, () => {
    const code = `Map.prototype.${method} = function () {};
      WeakMap.prototype.${method} = function () {};
      new Map().${method}({}, () => 1); new WeakMap().${method}({}, () => 1);`;
    const result = detectFeatures(code, 16, new Set(), {
      ast: parse(code, "script", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });
});

[
  {
    feature: "ArrayPrototypeAt",
    code: 'Array.prototype.at||Object.defineProperty(Array.prototype,"at",{value(){}});[1].at(-1);',
  },
  {
    feature: "ObjectFromEntries",
    code: "if (!Object.fromEntries) Object.fromEntries = function () {};Object.fromEntries([]);",
  },
  {
    feature: "ArrayFlatMap",
    code: "if (!Array.prototype.flatMap) { Array.prototype.flatMap = function () {}; } [1].flatMap(x => [x]);",
  },
  {
    feature: "PromiseAllSettled",
    code: "Promise.allSettled = function () {}; Promise.allSettled([]);",
  },
  {
    feature: "DateToTemporalInstant",
    code: "Date.prototype.toTemporalInstant = function () {}; new Date().toTemporalInstant();",
  },
].forEach(({ feature, code }) => {
  const options = { ast: parse(code, "script", 2026), targetBrowsers: CHROME_63 };

  test(`checkForPolyfills should accept ${feature} installed on its builtin`, () => {
    const result = detectFeatures(code, 9, new Set(), {
      ...options,
      checkForPolyfills: true,
    });

    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  test(`${feature} installed on its builtin should still fail without checkForPolyfills`, () => {
    assert.throws(
      () => detectFeatures(code, 9, new Set(), options),
      (error) => error.features.includes(feature),
    );
  });
});

test("checkForPolyfills should not accept a method installed on another builtin", () => {
  const code =
    'Object.defineProperty(String.prototype, "includes", { value() {} });[1].includes(1);';

  assert.throws(
    () =>
      detectFeatures(code, 6, new Set(), {
        ast: parse(code, "script", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("ArrayPrototypeIncludes"),
  );
});

[
  ["toSorted", "", "ArrayToSorted"],
  ["toReversed", "", "ArrayToReversed"],
  ["with", "0, 1", "ArrayWith"],
].forEach(([method, args, feature]) => {
  const install = `Array.prototype.${method} = function () { return this; };`;
  const receivers = [
    "new Uint8Array([2, 1])",
    "new Int16Array([2, 1])",
    "Uint8Array.from([2, 1])",
    "new Uint8Array([2, 1]).slice()",
  ];

  receivers.forEach((receiver) => {
    test(`Array ${method} polyfills do not cover ${receiver}`, () => {
      const code = `${install} const bytes = ${receiver}; [2, 1].${method}(${args}); bytes.${method}(${args});`;
      assert.throws(
        () =>
          detectFeatures(code, 13, new Set(), {
            ast: parse(code, "script", 2026),
            checkForPolyfills: true,
          }),
        (error) => error.features.includes(feature),
      );
    });
  });

  test(`Array ${method} polyfills still cover Array receivers`, () => {
    const code = `${install} const values = [2, 1]; values.${method}(${args});`;
    const result = detectFeatures(code, 13, new Set(), {
      ast: parse(code, "script", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
    assert.strictEqual(result.foundFeatures[feature], true);
  });

  test(`matching Array and Uint8Array ${method} polyfills cover both receivers`, () => {
    const byteInstall = `Uint8Array.prototype.${method} = function () { return this; };`;
    const code = `${install} ${byteInstall} [2, 1].${method}(${args}); new Uint8Array([2, 1]).${method}(${args});`;
    const result = detectFeatures(code, 13, new Set(), {
      ast: parse(code, "script", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  test(`matching Int16Array ${method} polyfills cover aliases and chains`, () => {
    const byteInstall = `Int16Array.prototype.${method} = function () { return this; };`;
    const code = `${install} ${byteInstall} const bytes = Int16Array.from([2, 1]).slice(); const alias = bytes; [2, 1].${method}(${args}); alias.${method}(${args});`;
    const result = detectFeatures(code, 13, new Set(), {
      ast: parse(code, "script", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  [
    "let values; if (flag) values = new Int16Array(2); else values = new Uint16Array(2); values",
    "let values; if (flag) values = new Int16Array(2); else values = new Uint16Array(2); const alias = values; alias.slice().subarray(0)",
    "let values; if (first) values = new Int16Array(2); else if (second) values = new Uint16Array(2); else values = new Uint8Array(2); values",
  ].forEach((receiver) => {
    const signedInstall = `Int16Array.prototype.${method} = function () { return this; };`;
    const unsignedInstall = `Uint16Array.prototype.${method} = function () { return this; };`;
    const byteInstall = `Uint8Array.prototype.${method} = function () { return this; };`;
    const patched = `${install} ${signedInstall} ${unsignedInstall} ${byteInstall}`;
    const partial = `${install} ${signedInstall} ${byteInstall}`;

    test(`matching ${method} polyfills cover merged receivers: ${receiver}`, () => {
      const code = `${patched} ${receiver}.${method}(${args});`;
      const result = detectFeatures(code, 13, new Set(), {
        ast: parse(code, "script", 2026),
        checkForPolyfills: true,
      });
      assert.deepStrictEqual(result.unsupportedFeatures, []);
    });

    test(`partial ${method} polyfills reject merged receivers: ${receiver}`, () => {
      const code = `${partial} ${receiver}.${method}(${args});`;
      assert.throws(
        () =>
          detectFeatures(code, 13, new Set(), {
            ast: parse(code, "script", 2026),
            checkForPolyfills: true,
          }),
        (error) => error.features.includes(feature),
      );
    });
  });
});

test("Array polyfills do not cover unclassified global-object receivers", () => {
  const code =
    "Array.prototype.toSorted = function () { return this; }; new globalThis.Uint8Array(1).toSorted();";
  assert.throws(
    () =>
      detectFeatures(code, 13, new Set(), {
        ast: parse(code, "script", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("ArrayToSorted"),
  );
});

test("polyfill hints do not hide typed-array calls before Array calls", () => {
  const code =
    "/* polyfill */ Array.prototype.toSorted = function () { return this; }; new Uint8Array(1).toSorted(); [1].toSorted();";
  assert.throws(
    () =>
      detectFeatures(code, 13, new Set(), {
        ast: parse(code, "script", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("ArrayToSorted"),
  );
});

test("a matching Uint8Array polyfill covers a typed-array-only call", () => {
  const code =
    "Uint8Array.prototype.toSorted = function () { return this; }; new Uint8Array(1).toSorted();";
  const result = detectFeatures(code, 13, new Set(), {
    ast: parse(code, "script", 2026),
    checkForPolyfills: true,
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

["Object", "Map"].forEach((receiver) => {
  const code = `${receiver}.groupBy([1], (value) => value);`;
  const feature = `${receiver}GroupBy`;

  ["safari", "ios_saf"].forEach((browser) => {
    test(`${feature} should fail for ${browser} 17.0 despite the older Array API`, () => {
      assert.throws(
        () => checkBrowserFeatures(code, `${browser} 17.0`),
        (error) => {
          assert.deepStrictEqual(error.features, [feature]);
          assert.strictEqual(error.browserDetails[feature][0].requiredVersion, "17.4");
          return true;
        },
      );
    });

    test(`${feature} should pass for ${browser} 17.4`, () => {
      const result = checkBrowserFeatures(code, `${browser} 17.4`);
      assert.deepStrictEqual(result.unsupportedFeatures, []);
    });
  });
});

test("should check syntax features and globals against target browsers", () => {
  const code = "class Foo { static { Foo.ready = true; } } const p = new Proxy({}, {});";

  assert.throws(
    () =>
      detectFeatures(code, 13, new Set(), {
        ast: parse(code, "script", 2026),
        targetBrowsers: [
          { name: "safari_ios", version: "16.0" },
          { name: "ie", version: "11" },
        ],
      }),
    (error) => {
      assert.ok(error.features.includes("ClassStaticBlocks"));
      assert.ok(error.features.includes("Proxy"));
      assert.match(
        error.message,
        /ClassStaticBlocks \(safari_ios 16\.0 requires 16\.4, ie 11 has no support\)/,
      );
      assert.match(error.message, /Proxy \(ie 11 has no support\)/);
      return true;
    },
  );
});

test("compareVersions should compare dotted versions numerically", () => {
  assert.ok(compareVersions("15.4", "15.0") > 0);
  assert.ok(compareVersions("15.0", "15.4") < 0);
  assert.strictEqual(compareVersions("15", "15.0"), 0);
  assert.ok(compareVersions("16", "15.4") > 0);
  assert.ok(compareVersions("10.3", "9") > 0);
  assert.ok(compareVersions("16.9.0", "16.10.0") < 0);
});

test("isVersionSupported should handle boolean support values", () => {
  assert.strictEqual(isVersionSupported("1", true), true);
  assert.strictEqual(isVersionSupported("999", false), false);
});

test("isVersionSupported should compare target version against version_added", () => {
  assert.strictEqual(isVersionSupported("15.4", "15.4"), true);
  assert.strictEqual(isVersionSupported("16", "15.4"), true);
  assert.strictEqual(isVersionSupported("15.0", "15.4"), false);
});

test("isVersionSupported should preserve backports, removals, and reintroduction", () => {
  const periods = [
    { version_added: "18.20.0", version_removed: "19.0.0" },
    { version_added: "20.10.0" },
  ];
  assert.strictEqual(isVersionSupported("18.19.0", periods), false);
  assert.strictEqual(isVersionSupported("18.20.0", periods), true);
  assert.strictEqual(isVersionSupported("19.0.0", periods), false);
  assert.strictEqual(isVersionSupported("20.9.0", periods), false);
  assert.strictEqual(isVersionSupported("20.10.0", periods), true);
});

test("getUnsupportedBrowsers should name the next supported release after a removal", () => {
  const unsupported = [{ name: "nodejs", version: "19.0.0" }];
  const supported = [{ name: "nodejs", version: "18.20.0" }];
  const result = getUnsupportedBrowsers("ImportAttributes", unsupported);
  assert.deepStrictEqual(result, [
    { name: "nodejs", version: "19.0.0", requiredVersion: "20.10.0" },
  ]);
  assert.deepStrictEqual(getUnsupportedBrowsers("ImportAttributes", supported), []);
  assert.strictEqual(
    formatFeatureWithBrowsers("ImportAttributes", result),
    "ImportAttributes (nodejs 19.0.0 requires 20.10.0)",
  );
});

test("getUnsupportedBrowsers should report support removed without a replacement", () => {
  const browserSupport = {
    Feature: { chrome: [{ version_added: "10", version_removed: "20" }] },
  };
  assert.deepStrictEqual(
    getUnsupportedBrowsers("Feature", [{ name: "chrome", version: "20" }], browserSupport),
    [{ name: "chrome", version: "20", requiredVersion: false }],
  );
});

test("getUnsupportedBrowsers should return browsers below the required version", () => {
  const targetBrowsers = [
    { name: "safari_ios", version: "15.0" },
    { name: "chrome", version: "120" },
  ];

  const result = getUnsupportedBrowsers("ObjectHasOwn", targetBrowsers);

  assert.deepStrictEqual(result, [
    { name: "safari_ios", version: "15.0", requiredVersion: "15.4" },
  ]);
});

test("getUnsupportedBrowsers should report only the lowest unsupported version per browser", () => {
  const targetBrowsers = [
    { name: "safari_ios", version: "16.3" },
    { name: "safari_ios", version: "15.0" },
    { name: "safari_ios", version: "15.4" },
    { name: "safari", version: "16.0" },
  ];

  const result = getUnsupportedBrowsers("ClassStaticBlocks", targetBrowsers);

  assert.deepStrictEqual(result, [
    { name: "safari_ios", version: "15.0", requiredVersion: "16.4" },
    { name: "safari", version: "16.0", requiredVersion: "16.4" },
  ]);
});

test("getUnsupportedBrowsers should return empty when all browsers support the feature", () => {
  const targetBrowsers = [
    { name: "safari_ios", version: "15.4" },
    { name: "chrome", version: "120" },
  ];

  assert.deepStrictEqual(getUnsupportedBrowsers("ObjectHasOwn", targetBrowsers), []);
});

test("getUnsupportedBrowsers should fall back to empty for unmapped features", () => {
  const targetBrowsers = [{ name: "safari_ios", version: "9" }];

  assert.deepStrictEqual(getUnsupportedBrowsers("ArrayPrototypeGroup", targetBrowsers), []);
  assert.deepStrictEqual(getUnsupportedBrowsers("UnknownFeature", targetBrowsers), []);
});

test("getUnsupportedBrowsers should skip browsers without compat data", () => {
  const browserSupport = { Feature: { chrome: "10" } };
  const targetBrowsers = [{ name: "safari_ios", version: "1" }];

  assert.deepStrictEqual(getUnsupportedBrowsers("Feature", targetBrowsers, browserSupport), []);
});

test("getUnsupportedBrowsers should treat false as never supported", () => {
  const browserSupport = { Feature: { ie: false } };
  const targetBrowsers = [{ name: "ie", version: "11" }];

  assert.deepStrictEqual(getUnsupportedBrowsers("Feature", targetBrowsers, browserSupport), [
    { name: "ie", version: "11", requiredVersion: false },
  ]);
});

test("getUnsupportedBrowsers should return empty without target browsers", () => {
  assert.deepStrictEqual(getUnsupportedBrowsers("ObjectHasOwn", undefined), []);
  assert.deepStrictEqual(getUnsupportedBrowsers("ObjectHasOwn", []), []);
});

test("formatFeatureWithBrowsers should append browser requirements", () => {
  const formatted = formatFeatureWithBrowsers("ObjectHasOwn", [
    { name: "safari_ios", version: "15.0", requiredVersion: "15.4" },
    { name: "ie", version: "11", requiredVersion: false },
  ]);

  assert.strictEqual(
    formatted,
    "ObjectHasOwn (safari_ios 15.0 requires 15.4, ie 11 has no support)",
  );
  assert.strictEqual(formatFeatureWithBrowsers("ObjectHasOwn", []), "ObjectHasOwn");
  assert.strictEqual(formatFeatureWithBrowsers("ObjectHasOwn", undefined), "ObjectHasOwn");
});

test("formatTargetBrowsers should list browsers with versions", () => {
  const formatted = formatTargetBrowsers([
    { name: "chrome", version: "120" },
    { name: "safari_ios", version: "15.0" },
  ]);

  assert.strictEqual(formatted, "chrome 120, safari_ios 15.0");
});

const es2026Cases = [
  ["JSONParseSource", "JSON.parse(text, (k, v, context) => context.source);", ["json.parse"]],
  ["JSONRawJSON", "JSON.rawJSON(text);", ["json.raw-json"]],
  ["JSONIsRawJSON", "JSON.isRawJSON(value);", ["json.is-raw-json"]],
  ["ArrayFromAsync", "Array.fromAsync(values);", ["array.from-async"]],
  ["ErrorIsError", "Error.isError(value);", ["error.is-error"]],
  ["MathSumPrecise", "Math.sumPrecise(values);", ["math.sum-precise"]],
  ["IteratorConcat", "Iterator.concat(first, second);", ["iterator.concat"]],
  [
    "MapGetOrInsert",
    "new Map().getOrInsert(key, value);",
    ["map.get-or-insert", "weak-map.get-or-insert"],
  ],
  [
    "MapGetOrInsert",
    "new WeakMap().getOrInsert(key, value);",
    ["map.get-or-insert", "weak-map.get-or-insert"],
  ],
  [
    "MapGetOrInsertComputed",
    "new Map().getOrInsertComputed(key, fn);",
    ["map.get-or-insert-computed", "weak-map.get-or-insert-computed"],
  ],
  [
    "MapGetOrInsertComputed",
    "new WeakMap().getOrInsertComputed(key, fn);",
    ["map.get-or-insert-computed", "weak-map.get-or-insert-computed"],
  ],
  ["Uint8ArrayFromBase64", "Uint8Array.fromBase64(text);", ["uint8-array.from-base64"]],
  ["Uint8ArrayFromHex", "Uint8Array.fromHex(text);", ["uint8-array.from-hex"]],
  ["Uint8ArrayToBase64", "new Uint8Array(1).toBase64();", ["uint8-array.to-base64"]],
  ["Uint8ArrayToHex", "new Uint8Array(1).toHex();", ["uint8-array.to-hex"]],
  [
    "Uint8ArraySetFromBase64",
    "new Uint8Array(1).setFromBase64(text);",
    ["uint8-array.set-from-base64"],
  ],
  ["Uint8ArraySetFromHex", "new Uint8Array(1).setFromHex(text);", ["uint8-array.set-from-hex"]],
];

es2026Cases.forEach(([feature, code, modules]) => {
  test(`${feature}: ${code} is gated at ES2026`, () => {
    const ast = parse(code, "module", 2026);
    assert.throws(
      () => detectFeatures(code, 16, new Set(), { ast }),
      (error) => error.features.includes(feature),
    );
    assert.deepStrictEqual(detectFeatures(code, 17, new Set(), { ast }).unsupportedFeatures, []);
    const ignored = detectFeatures(code, 16, new Set([feature]), { ast });
    assert.deepStrictEqual(ignored.unsupportedFeatures, []);
  });

  test(`${feature}: ${code} respects explicit core-js imports`, () => {
    const imports = modules.map((name) => `import 'core-js/modules/es.${name}.js';`).join("\n");
    const polyfilled = `${imports}\n${code}`;
    const result = detectFeatures(polyfilled, 16, new Set(), {
      ast: parse(polyfilled, "module", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });
});

test("JSON source support respects browser boundaries", () => {
  const code = "JSON.parse(text, (k, v, c) => c.source);";
  const ast = parse(code, "module", 2026);
  const targetBrowsers = [{ name: "safari", version: "18.2" }];
  assert.throws(
    () => detectFeatures(code, 17, new Set(), { ast, targetBrowsers }),
    (error) => error.browserDetails.JSONParseSource[0].requiredVersion === "18.4",
  );
  const supported = [{ name: "safari", version: "18.4" }];
  assert.deepStrictEqual(
    detectFeatures(code, 17, new Set(), { ast, targetBrowsers: supported }).unsupportedFeatures,
    [],
  );
});

test("a Map-only shim cannot suppress WeakMap upsert requirements", () => {
  const code =
    "import 'core-js/modules/es.map.get-or-insert'; new WeakMap().getOrInsert(key, value);";
  assert.throws(
    () =>
      detectFeatures(code, 16, new Set(), {
        ast: parse(code, "module", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("MapGetOrInsert"),
  );
});

test("the existing installed-method detector supports a JSON.parse shim", () => {
  const code =
    "JSON.parse = function (text, reviver) { return reviver('', '', {source: text}); }; JSON.parse(text, (k, v, c) => c.source);";
  const result = detectFeatures(code, 16, new Set(), {
    ast: parse(code, "module", 2026),
    checkForPolyfills: true,
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("combined Map/WeakMap features require matching MDN support data", () => {
  ["getOrInsert", "getOrInsertComputed"].forEach((method) => {
    const map = bcd.javascript.builtins.Map[method].__compat.support;
    const weakMap = bcd.javascript.builtins.WeakMap[method].__compat.support;
    assert.deepStrictEqual(map, weakMap, `${method} support diverged: split the combined mapping`);
  });
});

const es2027Cases = [
  ["UsingDeclarations", "{ using resource = acquire(); }"],
  ["AwaitUsingDeclarations", "await using resource = acquire();"],
  ["SymbolDispose", "Symbol.dispose;"],
  ["SymbolAsyncDispose", "Symbol['asyncDispose'];"],
  ["AtomicsPause", "Atomics.pause();"],
  ["IteratorZip", "Iterator.zip([[1], [2]]);"],
  ["IteratorZipKeyed", "Iterator.zipKeyed({a: [1], b: [2]});"],
  ["IteratorChunks", "Iterator.from([1, 2]).chunks(2);"],
  ["IteratorWindows", "Iterator.from([1, 2]).windows(2);"],
  ["IteratorIncludes", "Iterator.from([1, 2]).includes(2);"],
  ["IteratorJoin", "Iterator.from([1, 2]).join(',');"],
  ["DateToTemporalInstant", "new Date().toTemporalInstant();"],
  ["Temporal", "Temporal.Now.instant();"],
  ["DisposableStack", "new DisposableStack();"],
  ["AsyncDisposableStack", "new AsyncDisposableStack();"],
  ["SuppressedError", "new SuppressedError(error, suppressed);"],
];

es2027Cases.forEach(([feature, code]) => {
  test(`${feature} requires ES2027`, () => {
    const ast = parse(code, "module", 2027);
    assert.throws(
      () => detectFeatures(code, 17, new Set(), { ast }),
      (error) => error.features.includes(feature),
    );
    const result = detectFeatures(code, 18, new Set(), { ast });
    assert.deepEqual(result.unsupportedFeatures, []);
    const ignored = detectFeatures(code, 17, new Set([feature]), { ast });
    assert.deepEqual(ignored.unsupportedFeatures, []);
  });

  test(`${feature} respects generated browser support`, () => {
    const ast = parse(code, "module", 2027);
    const unsupported = [{ name: "ie", version: "11" }];
    assert.throws(
      () => detectFeatures(code, 18, new Set(), { ast, targetBrowsers: unsupported }),
      (error) => error.browserDetails[feature]?.[0].requiredVersion === false,
    );
    const support = FEATURE_BROWSER_SUPPORT[feature];
    const supported = Object.entries(support).find(([, version]) => typeof version === "string");
    assert(supported, `No versioned browser support for ${feature}`);
    const [name, version] = supported;
    const result = detectFeatures(code, 18, new Set(), {
      ast,
      targetBrowsers: [{ name, version }],
    });
    assert.deepEqual(result.unsupportedFeatures, []);
  });

  const module = FEATURE_CORE_JS_MODULES[feature];
  if (!module) return;
  test(`${feature} accepts its explicit core-js module`, () => {
    const polyfilled = `import "core-js/modules/${module}.js";\n${code}`;
    const ast = parse(polyfilled, "module", 2027);
    assert.throws(
      () => detectFeatures(polyfilled, 17, new Set(), { ast }),
      (error) => error.features.includes(feature),
    );
    const result = detectFeatures(polyfilled, 17, new Set(), {
      ast,
      checkForPolyfills: true,
    });
    assert.deepEqual(result.unsupportedFeatures, []);
  });
});

test("browser feature data takes precedence over a conservative edition baseline", () => {
  const code = "Atomics.pause();";
  const ast = parse(code, "module", 2027);
  const targetBrowsers = [{ name: "safari", version: "18.4" }];
  const result = detectFeatures(code, 16, new Set(), { ast, targetBrowsers });
  assert.deepEqual(result.unsupportedFeatures, []);
  const mixed = targetBrowsers.concat({ name: "ie", version: "11" });
  assert.throws(
    () => detectFeatures(code, 16, new Set(), { ast, targetBrowsers: mixed }),
    (error) => error.browserDetails.AtomicsPause[0].name === "ie",
  );
});

test("unknown browser support retains the edition fallback", () => {
  const code = "Atomics.pause();";
  const ast = parse(code, "module", 2027);
  const targetBrowsers = [{ name: "unknown", version: "1" }];
  assert.throws(
    () => detectFeatures(code, 17, new Set(), { ast, targetBrowsers }),
    (error) => error.features.includes("AtomicsPause"),
  );
});

test("array mutation chains retain iterator browser requirements", () => {
  const code = "[1, 2].sort().reverse().fill(0).copyWithin(0, 1).splice(0, 1).values().map(fn);";
  const ast = parse(code, "module", 2026);
  const targetBrowsers = [{ name: "chrome", version: "120" }];
  assert.throws(
    () => detectFeatures(code, 16, new Set(), { ast, targetBrowsers }),
    (error) => error.browserDetails.IteratorMap?.[0].requiredVersion === "122",
  );
  const supported = [{ name: "chrome", version: "122" }];
  const result = detectFeatures(code, 16, new Set(), { ast, targetBrowsers: supported });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("Iterator.from can be explicitly polyfilled with its constructor", () => {
  const code =
    "import 'core-js/modules/es.iterator.constructor'; import 'core-js/modules/es.iterator.from'; Iterator.from([]);";
  const result = detectFeatures(code, 15, new Set(), {
    ast: parse(code, "module", 2026),
    checkForPolyfills: true,
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("an unrelated iterator polyfill does not suppress map detection", () => {
  const code = "import 'core-js/modules/es.iterator.filter'; [].values().map(fn);";
  assert.throws(
    () =>
      detectFeatures(code, 15, new Set(), {
        ast: parse(code, "module", 2026),
        checkForPolyfills: true,
      }),
    (error) => error.features.includes("IteratorMap"),
  );
});

test("installed Iterator.prototype methods use the existing polyfill detector", () => {
  const code = "Iterator.prototype.map = function (fn) { return this; }; [].values().map(fn);";
  const result = detectFeatures(code, 15, new Set(["Iterator"]), {
    ast: parse(code, "module", 2026),
    checkForPolyfills: true,
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});

test("iterator support preserves Chrome's removal and reintroduction", () => {
  const code = "[].values().map(fn);";
  const ast = parse(code, "module", 2026);
  ["117", "118", "122"].forEach((version) => {
    const targetBrowsers = [{ name: "chrome", version }];
    const result = detectFeatures(code, 16, new Set(), { ast, targetBrowsers });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });
  ["116", "119", "120", "121"].forEach((version) => {
    const targetBrowsers = [{ name: "chrome", version }];
    assert.throws(
      () => detectFeatures(code, 16, new Set(), { ast, targetBrowsers }),
      (error) => error.features.includes("IteratorMap"),
    );
  });
});

test("an iterator flatMap polyfill does not require an array flatMap polyfill", () => {
  const code = "import 'core-js/modules/es.iterator.flat-map'; [].values().flatMap(fn);";
  const result = detectFeatures(code, 9, new Set(), {
    ast: parse(code, "module", 2026),
    checkForPolyfills: true,
  });
  assert.deepStrictEqual(result.unsupportedFeatures, []);
});
