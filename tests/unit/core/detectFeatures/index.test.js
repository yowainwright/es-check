const { describe, it } = require("node:test");
const assert = require("node:assert");
const acorn = require("acorn");
const detectFeatures = require("../../../../lib/core/detectFeatures");
const detectPolyfills = detectFeatures.detectPolyfills;
const filterPolyfilled = detectFeatures.filterPolyfilled;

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

const parse = (code, sourceType = "script") => acorn.parse(code, { ecmaVersion: 2025, sourceType });

function createSilentLogger() {
  return {
    info: () => {},
    error: () => {},
    warn: () => {},
    debug: () => {},
    isLevelEnabled: () => false,
  };
}

describe("detectFeatures / Basic functionality", () => {
  it("checks Node syntax and built-ins after applying ignores and polyfills", () => {
    const code =
      "Object.groupBy = function () {}; Object.groupBy(items, key); Promise.withResolvers(); x?.y;";
    const ast = parse(code);
    const nodeTarget = { name: "nodejs", version: "12.0.0" };
    const options = { ast, nodeTarget, checkForPolyfills: true };
    const ignore = new Set(["PromiseWithResolvers"]);
    assert.throws(
      () => detectFeatures(code, null, "script", ignore, options),
      (error) => {
        assert.deepStrictEqual(error.features, ["OptionalChaining"]);
        assert.match(error.message, /requires 14\.0\.0/);
        return true;
      },
    );
  });

  it("requires Node 23 for duplicate capture names in different alternatives", () => {
    const code = "/(?<year>[0-9]{4})-|(?<year>[0-9]{2})/;";
    const ast = parse(code);
    const check = (version) => {
      const nodeTarget = { name: "nodejs", version };
      return detectFeatures(code, null, "script", new Set(), { ast, nodeTarget });
    };
    assert.throws(() => check("22.20.0"), /DuplicateNamedCaptureGroups.*requires 23\.0\.0/);
    assert.deepStrictEqual(check("23.0.0").unsupportedFeatures, []);
  });

  it("reports missing Node data instead of assuming compatibility", () => {
    const code = "[1].group(key);";
    const ast = parse(code);
    const nodeTarget = { name: "nodejs", version: "22.0.0" };
    assert.throws(
      () => detectFeatures(code, null, "script", new Set(), { ast, nodeTarget }),
      /ArrayPrototypeGroup.*unknown support/,
    );
  });

  it("should throw when AST is not provided", () => {
    const code = "const x = 1;";

    assert.throws(() => detectFeatures(code, 6, "script", new Set(), {}), {
      message: "AST is required for feature detection",
    });
  });

  it("should throw when options is omitted", () => {
    const code = "const x = 1;";

    assert.throws(() => detectFeatures(code, 6, "script", new Set()), {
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

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 6, "script", new Set(), {
      ast: parse(code),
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
      detectFeatures(code, 5, "script", new Set(), { ast: parse(code) });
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
      const { unsupportedFeatures } = detectFeatures(code, 5, "script", ignoreList, {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
      });

      assert.strictEqual(foundFeatures.Proxy, false);
      assert.strictEqual(unsupportedFeatures.length, 0);
    } catch (error) {
      assert.fail("Should not throw for a block-assigned global polyfill");
    }
  });

  it("should not report array-destructured global references", () => {
    const code = "[Proxy] = shims; new Proxy(target, handler);";

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
      ast: parse(code),
    });

    assert.strictEqual(foundFeatures.Proxy, false);
    assert.strictEqual(unsupportedFeatures.includes("Proxy"), false);
  });

  it("should not report object-destructured global references", () => {
    const code = "({ Proxy } = shims); new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => {
        assert.strictEqual(error.features.includes("Proxy"), false);
        return error.features.includes("Destructuring");
      },
    );
  });

  it("should report unsupported globals before later assignments", () => {
    const code = "new Proxy(target, handler); Proxy = function() {};";

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals before later assignments in the same sequence", () => {
    const code = "(new Proxy(target, handler), Proxy = function() {});";

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should allow try-assigned global references", () => {
    const code = "try { Proxy = function() {}; } finally {} new Proxy(target, handler);";

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals with compound assignments", () => {
    const code = "Proxy += value; new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should report unsupported globals with logical assignments", () => {
    const code = "Proxy &&= function() {}; new Proxy(target, handler);";

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Proxy"),
    );
  });

  it("should allow typeof global guards", () => {
    const code = 'typeof Promise !== "undefined";';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const ast = parse(code);
      const check = () => detectFeatures(code, version, "script", new Set(), { ast });
      assert.throws(check, { features: [feature] });
    });
  });

  it("should allow member typeof guards", () => {
    const code = `
      export const b = (s) => typeof String.prototype.isWellFormed === "function" ? s.isWellFormed() : true;
      export const c = (x) => typeof Uint8Array.fromBase64 === "function" ? Uint8Array.fromBase64(x) : null;
    `;

    const { unsupportedFeatures } = detectFeatures(code, 13, "module", new Set(), {
      ast: parse(code, "module"),
    });

    assert.deepStrictEqual(unsupportedFeatures, []);
  });

  it("accepts a guarded template literal on ES2017", () => {
    const code =
      'if (typeof String.prototype.isWellFormed === "function") `hello ${name}`.isWellFormed();';
    const result = detectFeatures(code, 8, "script", new Set(), { ast: parse(code) });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  it("still checks the factory inside a guarded Promise call", () => {
    const code =
      'if (typeof Promise.prototype.finally === "function") Array.fromAsync(xs).finally(cleanup);';
    const check = () => detectFeatures(code, 8, "script", new Set(), { ast: parse(code) });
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
      const result = detectFeatures(code, version, "script", new Set(), { ast: parse(code) });
      assert.deepStrictEqual(result.unsupportedFeatures, []);
    });

    it(`reports ${call} when ${builtin} is shadowed inside the guard`, () => {
      const code = `if (${guard}) { const ${builtin} = other; ${call}; }`;
      const check = () => detectFeatures(code, version, "script", new Set(), { ast: parse(code) });
      assert.throws(check, { features: [feature] });
    });
  });

  it("should report member features outside typeof guards", () => {
    const code = 'typeof String.prototype.isWellFormed === "function"; s.isWellFormed();';

    assert.throws(
      () => detectFeatures(code, 13, "script", new Set(), { ast: parse(code) }),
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
    const check = () => detectFeatures(code, 13, "module", new Set(), { ast });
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
      const options = { ast: parse(code), checkForPolyfills: true };
      const check = () => detectFeatures(code, 13, "script", new Set(), options);
      assert.throws(check, { features: ["ArrayToSorted"] });
    });
  });

  it("should report globals in disjunctive typeof guards", () => {
    const code = 'if (fallback || typeof Reflect !== "undefined") { Reflect.get(a, b); }';

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should allow negative typeof or guards", () => {
    const code = 'typeof Reflect === "undefined" || Reflect.get(a, b);';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should report globals in positive typeof or guards", () => {
    const code = 'typeof Reflect !== "undefined" || Reflect.get(a, b);';

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should report globals in compound false typeof or guards", () => {
    const code = '(typeof Reflect === "undefined" && condition) || Reflect.get(a, b);';

    assert.throws(
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Reflect"),
    );
  });

  it("should allow compound true typeof and guards", () => {
    const code = '(typeof Reflect !== "undefined" && condition) && Reflect.get(a, b);';

    try {
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
        ast: parse(code),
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
      () => detectFeatures(code, 5, "script", new Set(), { ast: parse(code) }),
      (error) => error.features.includes("Reflect"),
    );
  });
});

describe("detectFeatures / detectPolyfills", () => {
  it("should detect polyfills when checkForPolyfills is enabled", () => {
    const code = `
        import 'core-js/modules/es.array.to-sorted';

        const arr = [3, 1, 2];
        const sorted = arr.toSorted();
      `;

    const options = { checkForPolyfills: true, ast: parse(code, "module") };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, "module", new Set(), options);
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

    const options = { checkForPolyfills: true, ast: parse(code) };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, "script", new Set(), options);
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

    const options = { checkForPolyfills: true, ast: parse(code) };

    try {
      const { unsupportedFeatures } = detectFeatures(code, 2020, "script", new Set(), options);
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
      detectFeatures(code, 8, "module", new Set(), options);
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

    const { foundFeatures } = detectFeatures(code, 6, "module", new Set(), {
      ast: parse(code, "module"),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some features in ES modules");
  });
});

describe("detectFeatures / ignorePolyfillable option (#390)", () => {
  const rawJSONCode = 'Iterator.from([]); JSON.isRawJSON(JSON.rawJSON("1"));';

  it("should report Iterator and raw JSON APIs without ignoring polyfills (#444)", () => {
    const ast = parse(rawJSONCode);
    assert.throws(() => detectFeatures(rawJSONCode, 8, "script", new Set(), { ast }), {
      features: ["IteratorFrom", "JSONRawJSON", "JSONIsRawJSON", "Iterator"],
    });
  });

  [true, "core-js"].forEach((ignorePolyfillable) => {
    it(`should ignore Iterator and raw JSON APIs with ${ignorePolyfillable} (#444)`, () => {
      const ast = parse(rawJSONCode);
      const options = { ast, ignorePolyfillable };
      assert.doesNotThrow(() => detectFeatures(rawJSONCode, 8, "script", new Set(), options));
    });

    it(`should still reject BigInt alongside ignored APIs with ${ignorePolyfillable}`, () => {
      const code = `${rawJSONCode} 0n;`;
      const ast = parse(code);
      const options = { ast, ignorePolyfillable };
      assert.throws(() => detectFeatures(code, 8, "script", new Set(), options), {
        features: ["BigInt"],
      });
    });
  });

  it("should not throw for polyfillable features when ignorePolyfillable is set", () => {
    const code = `
        const sorted = [3, 1, 2].toSorted();
        const reversed = [1, 2].toReversed();
      `;

    const options = { ast: parse(code), ignorePolyfillable: true };

    try {
      detectFeatures(code, 8, "script", new Set(), options);
    } catch (error) {
      assert.fail("Should not throw for polyfillable features with ignorePolyfillable");
    }
  });

  it("should still throw for non-polyfillable features when ignorePolyfillable is set", () => {
    const code = `const x = 0n;`;

    const options = { ast: parse(code), ignorePolyfillable: true };

    assert.throws(() => {
      detectFeatures(code, 8, "script", new Set(), options);
    });
  });

  it("should filter only core-js polyfillable features with ignorePolyfillable=core-js", () => {
    const code = `const sorted = [3, 1, 2].toSorted();`;

    const options = { ast: parse(code), ignorePolyfillable: "core-js" };

    try {
      detectFeatures(code, 8, "script", new Set(), options);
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
      const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 13, "script", new Set(), {
        ast: parse(code),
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
    const { ES_FEATURES } = require("../../../../lib/constants");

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
    const { foundFeatures } = detectFeatures(code, 2020, "script", new Set(), {
      ast: parse(code),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2020 features");
  });

  it("should detect ES2021 features", () => {
    const code = `
        const str = 'hello';
        const replaced = str.replaceAll('l', 'x');
      `;
    const { foundFeatures } = detectFeatures(code, 2021, "script", new Set(), {
      ast: parse(code),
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

    const { foundFeatures } = detectFeatures(code, 2022, "script", new Set(), {
      ast: parse(code),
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

    const { foundFeatures } = detectFeatures(code, 2024, "script", new Set(), {
      ast: parse(code),
    });
    assert(Object.values(foundFeatures).some(Boolean), "Should detect some ES2024 features");
  });

  it("should allow ArrayBuffer transfer in ES2024", () => {
    const code = "buffer.transfer(8); buffer.transferToFixedLength(8);";

    try {
      detectFeatures(code, 15, "script", new Set(), { ast: parse(code) });
    } catch (error) {
      assert.fail("Should not throw for ArrayBuffer transfer in ES2024");
    }
  });

  it("should reject ArrayBuffer transfer before ES2024", () => {
    const code = "buffer.transfer(8);";

    assert.throws(
      () => detectFeatures(code, 14, "script", new Set(), { ast: parse(code) }),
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

    const { foundFeatures } = detectFeatures(code, 2025, "script", new Set(), {
      ast: parse(code),
    });
    assert.strictEqual(foundFeatures.DuplicateNamedCaptureGroups, true);
  });

  it("should allow Intl.DurationFormat in ES2025", () => {
    const code = 'new Intl.DurationFormat("en");';
    const ast = parse(code);
    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 16, "script", new Set(), {
      ast,
    });

    assert.strictEqual(foundFeatures.IntlDurationFormat, true);
    assert.deepStrictEqual(unsupportedFeatures, []);
  });

  it("should reject Intl.DurationFormat before ES2025", () => {
    const code = 'new Intl.DurationFormat("en");';
    const ast = parse(code);

    assert.throws(() => detectFeatures(code, 15, "script", new Set(), { ast }), {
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

    const { foundFeatures } = detectFeatures(code, 17, "script", new Set(), {
      ast: parse(code),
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
      const ast = parse(code);
      const options = { ast };
      const result = detectFeatures(code, minVersion, "script", new Set(), options);
      assert.strictEqual(result.foundFeatures[feature], expected);
      const checkEarlier = () => detectFeatures(code, minVersion - 1, "script", new Set(), options);
      if (expected) assert.throws(checkEarlier, { features: [feature] });
      else assert.deepStrictEqual(checkEarlier().unsupportedFeatures, []);
      const ignored = detectFeatures(code, minVersion - 1, "script", new Set([feature]), options);
      assert.deepStrictEqual(ignored.unsupportedFeatures, []);
    });
  });

  it("should not detect ExponentOperator for ** inside string literals", () => {
    const code = 'var str = "This is a **bold** text";';
    const ast = acorn.parse(code, { ecmaVersion: 5 });

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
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

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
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

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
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

    const { foundFeatures, unsupportedFeatures } = detectFeatures(code, 5, "script", new Set(), {
      ast,
    });

    assert.strictEqual(foundFeatures.ExponentOperator, false);
    assert.strictEqual(foundFeatures.NumericSeparators, false);
    assert.strictEqual(foundFeatures.OptionalChaining, false);
    assert.strictEqual(unsupportedFeatures.length, 0, "Should have no unsupported features");
  });
});
