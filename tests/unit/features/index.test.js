const { describe, it, test } = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../../helpers");
const { detectFeatures } = require("../../../lib/detector");
const { detectFeaturesFromAST } = require("../../../lib/features");
const { GLOBAL_BUILTIN_NAMES } = require("../../../lib/constants/ast");

GLOBAL_BUILTIN_NAMES.forEach((name) => {
  test(`recognizes ${name} directly and through globalThis`, () => {
    const forms = [name, `globalThis.${name}`, `globalThis["${name}"]`];
    for (const code of forms) {
      assert.equal(detectFeaturesFromAST(parse(code))[name], true, code);
    }
  });
});

describe("detectFeaturesFromAST()", () => {
  it("ignores a local object shadowing the reviver parameter", () => {
    const ast = parse("JSON.parse(text, (k, v, c) => { { const c = custom; return c.source; } });");
    assert.strictEqual(detectFeaturesFromAST(ast).JSONParseSource, false);
  });

  it("checks top level await in computed method names", () => {
    const ast = parse("class Settings { [await name()]() {} }");
    assert.strictEqual(detectFeaturesFromAST(ast).TopLevelAwait, true);
  });

  it("does not follow method results through another initializer", () => {
    const ast = parse("const items = [1]; const sorted = items.slice(); sorted.at(0);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("skips custom methods that share an Array method name", () => {
    const ast = parse("const x = { toSorted() {} }; x.toSorted();");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayToSorted, false);
  });

  it("skips const declarations outside the current lexical scope", () => {
    const ast = parse("const ids = new Set(); function merge() { ids.union(other); }");
    assert.strictEqual(detectFeaturesFromAST(ast).SetUnion, false);
  });

  it("skips mutable bindings even when initialized with a built-in", () => {
    const ast = parse("let items = [1]; items.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("stops after one const initializer", () => {
    const ast = parse("const values = [1]; const copy = values; copy.at(0);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("ignores a custom union even when its variable ends in Set", () => {
    const ast = parse("const mySet = { union() {} }; mySet.union(other);");
    assert.strictEqual(detectFeaturesFromAST(ast).SetUnion, false);
  });

  it("should detect arrow functions", () => {
    const ast = parse("const fn = () => {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrowFunctions, true);
    assert.strictEqual(result.const, true);
  });

  it("should detect const and let", () => {
    const ast = parse("const a = 1; let b = 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.const, true);
    assert.strictEqual(result.let, true);
  });

  it("should detect template literals", () => {
    const ast = parse("const str = `hello ${name}`");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.TemplateLiterals, true);
  });

  it("should detect classes", () => {
    const ast = parse("class Foo {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.class, true);
  });

  it("keeps nested functions block-scoped inside class static blocks", () => {
    const ast = parse("class C { static { { function Float16Array() {} } new Float16Array(1); } }");
    assert.strictEqual(detectFeaturesFromAST(ast).Float16Array, true);
  });

  it("should detect class extends", () => {
    const ast = parse("class Foo extends Bar {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.extends, true);
  });

  it("should detect destructuring", () => {
    const ast = parse("const { a } = obj");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Destructuring, true);
  });

  it("should detect spread in arrays", () => {
    const ast = parse("const arr = [...other]");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArraySpread, true);
  });

  it("should detect exponentiation operator", () => {
    const ast = parse("const x = 2 ** 3");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ExponentOperator, true);
  });

  it("should detect optional chaining", () => {
    const ast = parse("const x = obj?.prop");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.OptionalChaining, true);
  });

  it("should detect nullish coalescing", () => {
    const ast = parse("const x = a ?? b");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.NullishCoalescing, true);
  });

  it("should detect Promise.resolve", () => {
    const ast = parse("Promise.resolve(1)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.PromiseResolve, true);
  });

  it("should detect new Map()", () => {
    const ast = parse("new Map()");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Map, true);
  });

  it("should detect globalThis", () => {
    const ast = parse("globalThis.foo");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.globalThis, true);
  });

  it("should detect globals that are not hand-written ES features", () => {
    const ast = parse("new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should not detect globalThis from object literal keys", () => {
    const ast = parse("const obj = { globalThis: true };");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.globalThis, false);
  });

  it("should not detect shadowed globalThis references", () => {
    const ast = parse("const globalThis = { foo: true }; globalThis.foo;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.globalThis, false);
  });

  [
    "Proxy = shim; new Proxy(target, handler);",
    "(Proxy = shim), new Proxy(target, handler);",
    "{ Proxy = shim; } new Proxy(target, handler);",
    "[Proxy] = shims; new Proxy(target, handler);",
    "({ Proxy } = shims); new Proxy(target, handler);",
    "try { Proxy = shim; } finally {} new Proxy(target, handler);",
    "for (Proxy = shim; running;) new Proxy(target, handler);",
  ].forEach((code) => {
    it(`checks global uses independently of assignments: ${code}`, () => {
      assert.strictEqual(detectFeaturesFromAST(parse(code)).Proxy, true);
    });
  });

  it("should detect globals before later assignments", () => {
    const ast = parse("new Proxy(target, handler); Proxy = function() {};");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals before later assignments in the same sequence", () => {
    const ast = parse("(new Proxy(target, handler), Proxy = function() {});");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("checks the switch expression before entering the case scope", () => {
    const code = "switch (Promise.withResolvers()) { default: const Promise = custom; }";
    const ast = parse(code);
    assert.throws(() => detectFeatures(code, 13, new Set(), { ast }), {
      features: ["PromiseWithResolvers"],
    });
  });

  it("shares local declarations across switch cases and their tests", () => {
    const code =
      "switch (x) { case Promise.withResolvers(): break; default: const Promise = custom; }";
    assert.strictEqual(detectFeaturesFromAST(parse(code)).PromiseWithResolvers, false);
  });

  it("should detect globals when assignments are in non-default switch cases", () => {
    const ast = parse(
      "switch (kind) { case 1: Proxy = function() {}; } new Proxy(target, handler);",
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals when assignments are in conditional loops", () => {
    const ast = parse("while (false) { Proxy = function() {}; } new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals when assignments are nested in function scopes", () => {
    const ast = parse("function polyfill() { Proxy = function() {}; } new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals when assignments are conditional", () => {
    const ast = parse("if (false) { Proxy = function() {}; } new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals when assignments are compound", () => {
    const ast = parse("Proxy += value; new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  it("should detect globals when assignments are logical", () => {
    const ast = parse("Proxy &&= function() {}; new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, true);
  });

  [
    ["typeof Promise;", "Promise"],
    ["typeof Symbol.dispose;", "SymbolDispose"],
    ["typeof Promise.withResolvers;", "PromiseWithResolvers"],
    ["typeof Array.prototype.at;", "ArrayPrototypeAt"],
    ["typeof Float16Array < 'u';", "Float16Array"],
    ["typeof globalThis;", "globalThis"],
  ].forEach(([code, feature]) => {
    it(`allows a probe without a use: ${code}`, () => {
      assert.strictEqual(detectFeaturesFromAST(parse(code))[feature], false);
    });
  });

  [
    ['if (typeof Reflect !== "undefined") Reflect.get(a, b);', "Reflect"],
    ['typeof Reflect === "undefined" || Reflect.get(a, b);', "Reflect"],
    ['typeof Float16Array<"u"&&Float16Array;', "Float16Array"],
    ['typeof Float16Array>"u"?void 0:Float16Array;', "Float16Array"],
    ['typeof Float16Array.prototype === "object";', "Float16Array"],
    ['typeof Array.prototype.at === "function" ? [1].at(-1) : 0;', "ArrayPrototypeAt"],
    ['typeof Array.fromAsync === "function" && Array.fromAsync(items);', "ArrayFromAsync"],
    ['if (typeof Set.prototype.union === "function") new Set().union(other);', "SetUnion"],
    ['if (typeof Temporal !== "undefined") Temporal.Now.instant();', "Temporal"],
    [
      'if (typeof Map.prototype.getOrInsert === "function") new WeakMap().getOrInsert(k, v);',
      "MapGetOrInsert",
    ],
    [
      'if (typeof Uint8Array.fromBase64 === "function") Uint8Array.fromHex(x);',
      "Uint8ArrayFromHex",
    ],
    ['if (typeof Iterator !== "undefined") [1].values().map(fn);', "IteratorMap"],
    [
      'export class String {} if (typeof String.prototype.isWellFormed === "function") "hello".isWellFormed();',
      "StringIsWellFormed",
    ],
    ["JSON.parse(text, (k, v, context) => typeof context.source);", "JSONParseSource"],
  ].forEach(([code, feature]) => {
    it(`checks the feature use regardless of the guard: ${code}`, () => {
      assert.strictEqual(detectFeaturesFromAST(parse(code))[feature], true);
    });
  });

  it("does not use a guard to identify an ambiguous method", () => {
    const code = 'if (typeof String.prototype.isWellFormed === "function") value.isWellFormed();';
    assert.strictEqual(detectFeaturesFromAST(parse(code)).StringIsWellFormed, false);
  });

  it("should not detect imported names as global references", () => {
    const ast = parse("import { Proxy } from './proxy-shim.js'; Proxy.create(target);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect locally declared Promise constructors as the built-in Promise", () => {
    const ast = parse(`
        var Promise = function(executor) {
          executor(function() {});
        };
        new Promise(function(resolve) {
          resolve();
        });
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Promise, false);
  });

  it("should not detect Promise methods when Promise is shadowed in function scope", () => {
    const ast = parse(`
        function run(Promise) {
          return Promise.resolve(1);
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.PromiseResolve, false);
  });

  it("should detect Promise methods outside a shadowed scope", () => {
    const ast = parse(`
        function run(Promise) {
          return Promise.resolve(1);
        }
        Promise.resolve(2);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.PromiseResolve, true);
  });

  it("should not detect global static methods when the receiver is shadowed", () => {
    const ast = parse(`
        const Object = {
          values(value) {
            return value;
          },
        };
        Object.values({ a: 1 });
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ObjectValues, false);
  });

  it("should detect ArrayPrototypeGroup", () => {
    const ast = parse("const items = []; items.group(x => x.type)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeGroup, true);
  });

  it("should detect ArrayPrototypeGroupToMap", () => {
    const ast = parse("const items = []; items.groupToMap(x => x.type)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeGroupToMap, true);
  });

  it("should not detect ArrayPrototypeGroup for console.group", () => {
    const ast = parse("console.group('test')");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeGroup, false);
  });

  it("should detect Object.groupBy", () => {
    const ast = parse("Object.groupBy(arr, fn)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ObjectGroupBy, true);
  });

  it("should detect Map.groupBy", () => {
    const ast = parse("Map.groupBy(arr, fn)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGroupBy, true);
  });

  it("should detect import statements", () => {
    const ast = parse("import foo from 'bar'");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.import, true);
  });

  it("should detect export statements", () => {
    const ast = parse("export const x = 1");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.export, true);
  });

  it("should detect for-of loops", () => {
    const ast = parse("for (const x of arr) {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ForOf, true);
  });

  it("should detect default parameters", () => {
    const ast = parse("function foo(x = 1) {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.DefaultParams, true);
  });

  it("should detect rest parameters", () => {
    const ast = parse("function foo(...args) {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.RestSpread, true);
  });

  it("should detect LogicalAssignment with &&=", () => {
    const ast = parse("let x = 1; x &&= 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.LogicalAssignment, true);
  });

  it("should detect LogicalAssignment with ||=", () => {
    const ast = parse("let x = 1; x ||= 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.LogicalAssignment, true);
  });

  it("should detect LogicalAssignment with ??=", () => {
    const ast = parse("let x = null; x ??= 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.LogicalAssignment, true);
  });

  it("should not detect LogicalAssignment for regular assignment", () => {
    const ast = parse("let x = 1; x = 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.LogicalAssignment, false);
  });

  it("should not detect LogicalAssignment for compound assignment", () => {
    const ast = parse("let x = 1; x += 2;");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.LogicalAssignment, false);
  });

  it("should not detect TopLevelAwait for await inside async function", () => {
    const ast = parse("export async function a() { await Promise.all(); }");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.TopLevelAwait, false);
  });

  it("should detect TopLevelAwait for await at module level", () => {
    const ast = parse("const data = await fetch('url');");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.TopLevelAwait, true);
  });

  it("should not detect ErgonomicBrandChecks for regular 'in' operator", () => {
    const ast = parse("const b = {}; if ('c' in b) {}");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ErgonomicBrandChecks, false);
  });

  it("should detect ErgonomicBrandChecks for private field 'in' check", () => {
    const ast = parse("class Foo { #field; check(obj) { return #field in obj; } }");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ErgonomicBrandChecks, true);
  });

  it("should not detect ErrorCause for basic Error constructor", () => {
    const ast = parse("throw new Error('message');");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ErrorCause, false);
  });

  it("should detect ErrorCause for Error with cause option", () => {
    const ast = parse("throw new Error('message', { cause: err });");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ErrorCause, true);
  });

  it("should not detect RegExpEscape for direct RegExp constructor call", () => {
    const ast = parse("const re = RegExp(str, 'g');");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.RegExpEscape, false);
  });

  it("should detect RegExpEscape for RegExp.escape call", () => {
    const ast = parse("const escaped = RegExp.escape(str);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.RegExpEscape, true);
  });

  it("should detect ES2026 Stage 4 API methods", () => {
    const ast = parse(`
        const cache = new Map();
        const registry = new WeakMap();
        cache.getOrInsert(key, value);
        registry.getOrInsertComputed(key, () => value);
        Iterator.concat(first, second);
        JSON.rawJSON("1");
        Math.sumPrecise(values);
        Uint8Array.fromBase64(text);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
    assert.strictEqual(result.MapGetOrInsertComputed, true);
    assert.strictEqual(result.IteratorConcat, true);
    assert.strictEqual(result.JSONRawJSON, true);
    assert.strictEqual(result.MathSumPrecise, true);
    assert.strictEqual(result.Uint8ArrayFromBase64, true);
  });

  it("should detect Map upsert methods on direct constructed receivers", () => {
    const ast = parse(`
        new Map().getOrInsert(key, value);
        new WeakMap().getOrInsertComputed(key, () => value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
    assert.strictEqual(result.MapGetOrInsertComputed, true);
  });

  it("skips a Map stored on an object or class field", () => {
    const code = `
      const holder = {};
      holder.cache = new Map();
      holder.cache.getOrInsert(key, value);
      class Cache {
        data = new Map();
        read() { return this.data.getOrInsertComputed(key, init); }
      }
    `;
    const result = detectFeaturesFromAST(parse(code));
    assert.strictEqual(result.MapGetOrInsert, false);
    assert.strictEqual(result.MapGetOrInsertComputed, false);
  });

  it("should not detect Map upsert methods on generic receivers", () => {
    const ast = parse(`
        cache.getOrInsert(key, value);
        store.getOrInsertComputed(key, () => value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
    assert.strictEqual(result.MapGetOrInsertComputed, false);
  });

  it("should not share this receiver facts across classes", () => {
    const ast = parse(`
        class MapOwner {
          items = new Map();
        }

        class PlainOwner {
          get(key, value) {
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should not treat static Map fields as instance receivers", () => {
    const ast = parse(`
        class Cache {
          static items = new Map();

          get(key, value) {
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should let later class fields override earlier Map fields", () => {
    const ast = parse(`
        class Cache {
          items = new Map();
          items = customCache;

          get(key, value) {
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should let method receiver reassignment override class Map fields", () => {
    const ast = parse(`
        class Cache {
          items = new Map();

          get(key, value) {
            this.items = customCache;
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should expire Map receiver facts after reassignment", () => {
    const ast = parse(`
        let cache = new Map();
        cache = customCache;
        cache.getOrInsert(key, value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should not keep conditional Map receiver assignments after the branch", () => {
    const ast = parse(`
        let cache;
        if (enabled) {
          cache = new Map();
        }
        cache.getOrInsert(key, value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should keep outer Map receivers when branches shadow the same name", () => {
    const ast = parse(`
        const cache = new Map();
        if (enabled) {
          const cache = new Map();
        }
        cache.getOrInsert(key, value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should keep outer Map receivers when loops shadow the same name", () => {
    const ast = parse(`
        const cache = new Map();
        for (const cache of caches) {
          cache.size;
        }
        cache.getOrInsert(key, value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should not treat loop lexical Map bindings as global constructors", () => {
    const ast = parse(`
        for (const Map of constructors) {
          const cache = new Map();
          cache.getOrInsert(key, value);
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Map, false);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should not detect Map upsert methods from receiver names alone", () => {
    const ast = parse(`
        map.getOrInsert(key, value);
        weakMap.getOrInsertComputed(key, () => value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
    assert.strictEqual(result.MapGetOrInsertComputed, false);
  });

  it("should detect features in comma-separated expressions (#388)", () => {
    const ast = parse("42,[].toReversed()");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayToReversed, true);
  });

  it("should not detect ArrayPrototypeAt for object literal .at() call (#387)", () => {
    const ast = parse("({ at() {} }).at()");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should detect ArrayPrototypeAt for array .at() call", () => {
    const ast = parse("[1,2,3].at(-1)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, true);
  });

  [
    "(Array?.of(1)).at(0);",
    "(Array?.of)(1).at(0);",
    "const items = Array?.of(1); items.at(0);",
    "Array.prototype.at(0);",
  ].forEach((code) => {
    it(`reports Array.prototype.at before ES2022: ${code}`, () => {
      const ast = parse(code);
      assert.throws(() => detectFeatures(code, 12, new Set(), { ast }), {
        features: ["ArrayPrototypeAt"],
      });
    });
  });

  [
    "function read(Array) { return (Array?.of(1)).at(0); }",
    "const [first, ...tail] = values; tail.at(-1);",
    "const { ...items } = { at() {} }; items.at(-1);",
    "function last(...items) { return items.at(-1); }",
    "function last([, ...items]) { return items.at(-1); }",
    "try { run(); } catch ([...errors]) { errors.at(-1); }",
    "let items; [...items] = values; items.at(-1);",
    "const values = []; { values.at(-1); }",
    "const values = load(); values.at(-1);",
    "const values = flag ? [] : []; values.at(-1);",
  ].forEach((code) => {
    it(`requires a direct array or a local const initializer: ${code}`, () => {
      assert.strictEqual(detectFeaturesFromAST(parse(code)).ArrayPrototypeAt, false);
    });
  });

  it("identifies Array.prototype.at by the receiver regardless of variable name", () => {
    for (const name of ["items", "ids"]) {
      const array = parse(`const ${name} = [1]; ${name}.at(0);`);
      const custom = parse(`const ${name} = { at() {} }; ${name}.at(0);`);
      assert.strictEqual(detectFeaturesFromAST(array).ArrayPrototypeAt, true);
      assert.strictEqual(detectFeaturesFromAST(custom).ArrayPrototypeAt, false);
    }
  });

  it("skips .at() on captured or reassigned arrays", () => {
    const cases = [
      "const ids = [1]; const read = () => ids.at(0); read();",
      "function read() { let ids = [1]; return ids.at(0); }",
      "let ids; function read() { ids = [1]; return ids.at(0); }",
      "let ids = []; function read() { if (a) ids = [1]; else ids = [2]; return ids.at(0); }",
    ];
    cases.forEach((code) => {
      assert.strictEqual(detectFeaturesFromAST(parse(code)).ArrayPrototypeAt, false, code);
    });
  });

  it("does not infer an array from a copy of a reassigned variable in a closure", () => {
    const ast = parse(`
      let ids;
      if (a) ids = [1]; else ids = [2];
      const read = () => { const copy = ids; return copy.at(0); };
      ids = custom;
      read();
    `);
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("skips iterator and Set checks on captured mutable bindings", () => {
    const ast = parse(`
      let mySet = [1];
      const read = () => mySet.values().map(fn);
      const combine = () => mySet.union(other);
    `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.IteratorMap, false);
    assert.strictEqual(result.SetUnion, false);
  });

  it("treats a captured var as unknown even when an outer const has the same name", () => {
    const ast = parse(`
      const ids = [1];
      function run() {
        var ids = [2];
        const read = () => ids.slice().at(0);
        ids = custom;
        return read();
      }
    `);
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("should not detect ArrayPrototypeAt for custom object .at() with no args (#387)", () => {
    const ast = parse("const foo = { at() {} }; foo.at();");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should not detect ArrayPrototypeAt for .at() with string arg", () => {
    const ast = parse("foo.at('key');");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should detect ArrayPrototypeAt for .at() with negative numeric arg", () => {
    const ast = parse("const arr = [1]; arr.at(-1);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, true);
  });

  it("should not detect ArrayPrototypeAt for custom object .at() with numeric arg (#387)", () => {
    const ast = parse("const foo = { at() {} }; foo.at(-1);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should not detect OptionalCatchBinding for catch with param (ES5-valid)", () => {
    const ast = parse("try { fn(); } catch (error) { fallback(); }");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.OptionalCatchBinding, false);
  });

  it("should detect OptionalCatchBinding for catch without param (ES2019+)", () => {
    const ast = parse("try { throw 1; } catch { console.log('caught'); }");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.OptionalCatchBinding, true);
  });
});

describe("ES2025 syntax detection", () => {
  const cases = [
    ['import data from "x" with {type: "json"};', true, false, false],
    ['import "x" with {};', true, false, false],
    ['export {default} from "x" with {type: "json"};', true, false, false],
    ['export * from "x" with {};', true, false, false],
    ['import("x", {with: {type: "json"}});', true, true, false],
    ['import("x", {"with": {type: "json"}});', true, true, false],
    ['import("x", {["with"]: {type: "json"}});', true, true, false],
    ['import("x", options);', false, true, false],
    ['import("x", {});', false, true, false],
    ['import("x", {assert: {type: "json"}});', false, true, false],
    ['import("x" /* comment */, /* comment */);', false, true, false],
    ['import((("x")), /* comment */);', false, true, false],
    ['import((("x")));', false, false, false],
    ['import data from "x"; const options = {with: {type: "json"}};', false, false, false],
    ['import("x" /* with {type: "json"} */);', false, false, false],
    ['import data from "x" /* with {} */;', false, false, false],
    ["export const value = 1;", false, false, false],
    ["/(?i:pattern)/;", false, false, true],
    ["/(?im-s:pattern)/;", false, false, true],
    ["/(?-i:pattern)/i;", false, false, true],
    [String.raw`/\\(?s:.)/;`, false, false, true],
    [String.raw`/\(\?i:pattern\)/;`, false, false, false],
    ["/[(?i:pattern)]/;", false, false, false],
    ["/(?<name>pattern)(?:more)(?=end)/;", false, false, false],
    ['"(?i:pattern)";', false, false, false],
    ['new RegExp("(?i:pattern)");', false, false, false],
  ];

  cases.forEach(([code, attributes, options, modifiers]) => {
    it(`classifies ${code}`, () => {
      const found = detectFeaturesFromAST(parse(code), code);
      assert.strictEqual(found.ImportAttributes, attributes);
      assert.strictEqual(found.ImportOptions, options);
      assert.strictEqual(found.RegExpModifiers, modifiers);
    });
  });

  it("traverses dynamic import options for nested features", () => {
    const code = 'import("x", {with: {type: Array.fromAsync([])}});';
    const found = detectFeaturesFromAST(parse(code), code);
    assert.strictEqual(found.ArrayFromAsync, true);
  });

  it("does not treat import attribute keys as global references", () => {
    const code = 'import data from "x" with {Promise: "custom"};';
    const found = detectFeaturesFromAST(parse(code), code);
    assert.strictEqual(found.ImportAttributes, true);
    assert.strictEqual(found.Promise, false);
  });
});

const sourceCases = [
  ["JSON.parse(text, (k, v, c, raw = c.source) => raw);", true],
  ["JSON.parse(text, function (k, v, c, raw = c['source']) { return raw; });", true],
  ["JSON.parse(text, (k, v, c, {source} = c) => source);", true],
  ["JSON.parse(text, (k, v, c, read = () => c.source) => read());", false],
  ["JSON.parse(text, (k, v, c, raw = custom.source) => raw);", false],
  ["function f(JSON) { JSON.parse(text, (k, v, c, raw = c.source) => raw); }", false],
  ["JSON.parse(text, (k, v, c) => c.source);", true],
  ["JSON.parse(text, function (k, v, c) { return c['source']; });", true],
  ["JSON.parse(text, (k, v, {source}) => source);", true],
  ["JSON.parse(text, (k, v, {source: raw} = {}) => raw);", true],
  ["JSON.parse(text, (k, v, c) => { const alias = c; return alias.source; });", false],
  ["JSON.parse(text, (k, v, c) => { const {source} = c; return source; });", true],
  ["JSON.parse(text, (k, v, c) => { if (v) { const {source} = c; return source; } });", true],
  ["JSON.parse(text, (k, v, c) => { for (const x of v) { return c.source; } });", true],
  ["JSON.parse(text, (k, v, c) => { for (const c of v) { return c.source; } });", false],
  ["JSON.parse(text, (k, v, c) => { try {} catch (error) { return c.source; } });", true],
  ["JSON.parse(text, (k, v, c) => { try {} catch (c) { return c.source; } });", false],
  ["JSON.parse(text, (k, v, c) => { switch (k) { default: return c.source; } });", true],
  ["JSON.parse(text, (k, v, c) => { if (v) { return () => c.source; } });", false],
  ["JSON.parse(text, (k, v, c) => () => c.source);", false],
  ["JSON.parse(text, (k, v, c) => { if (flag) c = custom; return c.source; });", true],
  ["JSON.parse(text, (k, v, c) => { c = custom; return c.source; });", true],
  ["JSON.parse(text, (k, v, c) => ((c) => c.source)(custom));", false],
  ["JSON.parse(text, (k, v, c) => v);", false],
  ["JSON.parse(text, (k, v, c) => v); c.source;", false],
  ["JSON.parse(text, (k, v) => v.source);", false],
  ["JSON.parse(text);", false],
  ["function f(JSON) { JSON.parse(text, (k, v, c) => c.source); }", false],
  ["function f(globalThis) { globalThis.JSON.parse(text, (k, v, c) => c.source); }", false],
  ["function f(globalThis) { globalThis.JSON.parse(text, (k, v, {source}) => source); }", false],
  ["custom.parse(text, (k, v, c) => c.source);", false],
  ["function f(k, v, c) { return c.source; }", false],
  ['"JSON.parse(text, (k,v,c) => c.source)";', false],
];

sourceCases.forEach(([code, expected]) => {
  test(`JSON source context: ${code}`, () => {
    assert.strictEqual(
      detectFeaturesFromAST(parse(code, "module", 2026), code).JSONParseSource,
      expected,
    );
  });
});

const byteCases = [
  ["const bytes = new Uint8Array(2); bytes.toHex();", true],
  ["const bytes = Uint8Array.fromHex(text); bytes.toHex();", true],
  ["const bytes = Uint8Array.fromBase64(text); bytes.toHex();", true],
  ["Uint8Array.from(values).toHex();", true],
  ["Uint8Array.of(1).map(fn).slice().subarray().toHex();", false],
  ["new Uint8Array(4).toReversed().toSorted().with(0, 1).toHex();", false],
  ["new Uint8Array(4).fill(1).reverse().sort().copyWithin(0, 0).toHex();", false],
  [
    "let bytes; if (flag) bytes = new Uint8Array(1); else bytes = new Uint8Array(2); bytes.toHex();",
    false,
  ],
  ["const holder = {}; holder.bytes = new Uint8Array(1); holder.bytes.toHex();", false],
  ["const custom = {toHex() {}}; custom.toHex();", false],
  ["new Uint16Array(2).toHex();", false],
  ["new Uint8ClampedArray(2).toHex();", false],
  ["function f(Uint8Array) { new Uint8Array(1).toHex(); }", false],
  ["function f(bytes) { bytes.toHex(); }", false],
  ["let bytes = new Uint8Array(1); bytes = custom; bytes.toHex();", false],
  ["let bytes = new Uint8Array(1); if (flag) bytes = custom; bytes.toHex();", false],
];

byteCases.forEach(([code, expected]) => {
  test(`Uint8Array receiver: ${code}`, () => {
    assert.strictEqual(
      detectFeaturesFromAST(parse(code, "module", 2026), code).Uint8ArrayToHex,
      expected,
    );
  });
});

const falsePositiveCases = [
  ["IteratorIncludes", "[1, 2].includes(1);"],
  ["IteratorJoin", "[1, 2].join(',');"],
  ["IteratorChunks", "custom.chunks(2);"],
  ["IteratorWindows", "custom.windows(2);"],
  ["IteratorIncludes", "'text'.includes('t');"],
  ["IteratorJoin", "function f(it) { it.join(','); }"],
  ["IteratorZip", "function f(Iterator) { Iterator.zip(values); }"],
  ["IteratorZipKeyed", "function f(Iterator) { Iterator.zipKeyed(values); }"],
  ["IteratorChunks", "function f(Iterator) { Iterator.from(values).chunks(2); }"],
  ["IteratorJoin", "let it = [1].values(); it = custom; it.join(',');"],
  ["SymbolDispose", "function f(Symbol) { return Symbol.dispose; }"],
  ["SymbolAsyncDispose", "const Symbol = custom; Symbol.asyncDispose;"],
  ["SymbolDispose", "custom.dispose;"],
  ["SymbolDispose", "Symbol[key];"],
  ["AtomicsPause", "function f(Atomics) { Atomics.pause(); }"],
  ["Temporal", "function f(Temporal) { Temporal.Now.instant(); }"],
  ["Temporal", "typeof Temporal;"],
  ["DisposableStack", "function f(DisposableStack) { new DisposableStack(); }"],
  ["DateToTemporalInstant", "custom.toTemporalInstant();"],
  ["DateToTemporalInstant", "function f(Date) { new Date().toTemporalInstant(); }"],
  ["UsingDeclarations", "const text = 'using resource = acquire();';"],
  ["AwaitUsingDeclarations", "const text = 'await using resource = acquire();';"],
];

falsePositiveCases.forEach(([feature, code]) => {
  test(`${feature} excludes ${code}`, () => {
    assert.equal(detectFeaturesFromAST(parse(code, "module", 2027), code)[feature], false);
  });
});

const iteratorChains = [
  "Iterator.zip([[1], [2]]).map(fn).includes(1);",
  "Iterator.zipKeyed({a: [1]}).filter(fn).includes(1);",
  "Iterator.from([1]).chunks(1).map(fn).includes(1);",
  "Iterator.from([1]).windows(1).take(1).includes(1);",
  "function* values() { yield 1; } values().includes(1);",
];

iteratorChains.forEach((code) => {
  test(`skips iterator helper chains and generator returns: ${code}`, () => {
    assert.equal(detectFeaturesFromAST(parse(code, "module", 2027), code).IteratorIncludes, false);
  });
});

[
  ["{ using resource = acquire(); }", "UsingDeclarations"],
  ["for (using resource of resources) {}", "UsingDeclarations"],
  ["await using resource = acquire();", "AwaitUsingDeclarations"],
  ["async function f() { await using resource = acquire(); }", "AwaitUsingDeclarations"],
  ["for (await using resource of resources) {}", "AwaitUsingDeclarations"],
].forEach(([code, feature]) => {
  test(`resource declarations are recognized: ${code}`, () => {
    assert.equal(detectFeaturesFromAST(parse(code, "module", 2027), code)[feature], true);
    assert.throws(
      () =>
        detectFeatures(code, 17, new Set(), {
          ast: parse(code, "module", 2027),
          ignorePolyfillable: "core-js",
          checkForPolyfills: true,
        }),
      (error) => error.features.includes(feature),
    );
  });
});

test("resource bindings shadow ES2027 globals", () => {
  const code = "{ using Temporal = acquire(); Temporal.Now.instant(); }";
  assert.equal(detectFeaturesFromAST(parse(code, "module", 2027), code).Temporal, false);
});

for (const owner of ["Map", "WeakMap"]) {
  const methods = [
    ["getOrInsert", "MapGetOrInsert"],
    ["getOrInsertComputed", "MapGetOrInsertComputed"],
  ];
  for (const [method, feature] of methods) {
    const init = `new ${owner}()`;
    const call = `cache.${method}(key, value)`;
    const cases = [
      [`${init}.${method}(key, value)`, true],
      [`const cache = ${init}; ${call};`, true],
      [`export const cache = ${init}; ${call};`, true],
      [`function read() { const cache = ${init}; return ${call}; }`, true],
      [`if (ok) { const cache = ${init}; ${call}; }`, true],
      [`try {} finally { const cache = ${init}; ${call}; }`, true],
      [`for (; ok; ${init}.${method}(key, value)) {}`, true],
      [`const cache = ${init}; { ${call}; }`, false],
      [`const cache = ${init}; function read() { return ${call}; }`, false],
      [`const source = ${init}; const cache = source; ${call};`, false],
      [`function read(${owner}) { const cache = ${init}; ${call}; }`, false],
      [`let cache = ${init}; ${call};`, false],
      [`var cache = ${init}; ${call};`, false],
      [`let cache; if (flag) cache = ${init}; else cache = ${init}; ${call};`, false],
      [`let cache; for (; ok;) { cache = ${init}; break; } ${call};`, false],
      [`let cache; try { cache = ${init}; } finally { ${call}; }`, false],
      [`let cache; switch (key) { default: cache = ${init}; } ${call};`, false],
      [`function read(cache) { cache ||= ${init}; return ${call}; }`, false],
    ];
    for (const [code, expected] of cases) {
      test(`${owner} detection: ${code}`, () => {
        const ast = parse(code, "module", 2026);
        const check = (version) => detectFeatures(code, version, new Set(), { ast });
        assert.strictEqual(check(17).foundFeatures[feature], expected);
        if (expected) assert.throws(() => check(16), { features: [feature] });
        else assert.deepStrictEqual(check(16).unsupportedFeatures, []);
      });
    }
  }
}

function inspect(code) {
  return detectFeaturesFromAST(parse(code, "module", 2026), code);
}

const methods = [
  ["map", "fn", "IteratorMap"],
  ["filter", "fn", "IteratorFilter"],
  ["take", "2", "IteratorTake"],
  ["drop", "2", "IteratorDrop"],
  ["flatMap", "fn", "IteratorFlatMap"],
  ["reduce", "fn, 0", "IteratorReduce"],
  ["toArray", "", "IteratorToArray"],
  ["forEach", "fn", "IteratorForEach"],
  ["some", "fn", "IteratorSome"],
  ["every", "fn", "IteratorEvery"],
  ["find", "fn", "IteratorFind"],
];

methods.forEach(([method, args, feature]) => {
  test(`${feature} requires ES2025 for a proven iterator`, () => {
    const code = `const it = [1, 2].values(); it.${method}(${args});`;
    const ast = parse(code, "module", 2026);
    assert.strictEqual(inspect(code)[feature], true);
    assert.throws(
      () => detectFeatures(code, 15, new Set(), { ast }),
      (error) => error.features.includes(feature),
    );
    assert.deepStrictEqual(detectFeatures(code, 16, new Set(), { ast }).unsupportedFeatures, []);
  });

  test(`${feature} has browser and core-js compatibility data`, () => {
    const code = `[1, 2].values().${method}(${args});`;
    const ast = parse(code, "module", 2026);
    const targetBrowsers = [{ name: "chrome", version: "120" }];
    assert.throws(
      () => detectFeatures(code, 16, new Set(), { ast, targetBrowsers }),
      (error) => error.browserDetails[feature]?.[0].requiredVersion === "122",
    );
    const result = detectFeatures(code, 15, new Set(), {
      ast,
      ignorePolyfillable: "core-js",
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });

  test(`${feature} respects explicit core-js module imports`, () => {
    const moduleName = method.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    const code = `import 'core-js/modules/es.iterator.${moduleName}.js'; [1].values().${method}(${args});`;
    const result = detectFeatures(code, 15, new Set(), {
      ast: parse(code, "module", 2026),
      checkForPolyfills: true,
    });
    assert.deepStrictEqual(result.unsupportedFeatures, []);
  });
});

const positive = [
  "Array(3).values().map(fn);",
  "Array().entries().map(fn);",
  "String(value).matchAll(pattern).map(fn);",
  "const text = String(value); text[Symbol.iterator]().map(fn);",
  "const items = [1]; items.values().map(fn);",
  "const items = Array?.of(1); (items?.values()).map(fn);",
  "([1]?.values)().map(fn);",
  "const it = [1].values(); it.map(fn);",
  "const it = Array.from([1]).keys(); it.map(fn);",
  "const it = new Uint8Array(2).values(); it.map(fn);",
  "const it = new Set().values(); it.map(fn);",
  "const it = new Map().entries(); it.map(fn);",
  "const it = 'abc'[Symbol.iterator](); it.map(fn);",
  "const it = 'abc'.matchAll(/a/g); it.map(fn);",
  "[1].values().map(fn);",
  "new Array(1).entries().map(fn);",
  "new Uint8Array(1).values().map(fn);",
  "new Map().keys().map(fn);",
  "const map = new Map(); map.values().map(fn);",
  "new Set().values().map(fn);",
  "Iterator.from([]).map(fn);",
  "const it = Iterator.from([]); it.map(fn);",
  "'abc'[Symbol.iterator]().map(fn);",
];

positive.forEach((code) => {
  test(`recognizes an iterator receiver: ${code}`, () => {
    assert.strictEqual(inspect(code).IteratorMap, true);
  });
});

const negative = [
  "const arr = [1]; const it = arr.values(); it.map(fn);",
  "const arr = [1]; const it = arr?.values(); it.map(fn);",
  "const values = []; const alias = values; alias.values().map(fn);",
  "const items = { values() { return []; } }; items.values().map(fn);",
  "const source = Iterator.from([]); const it = source; it.map(fn);",
  "function* gen() { yield 1; } gen().map(fn);",
  "const it = [].values(); try {} finally { it.map(fn); }",
  "let it; if (flag) it = [].values(); else it = new Set().values(); it.map(fn);",
  "const holder = {}; holder.it = [].values(); holder.it.map(fn);",
  "[1].sort().values().map(fn);",
  "const arr = {sort() { return []; }}; arr.sort().values().map(fn);",
  "unknown.reverse().values().map(fn);",
  "function run(Array) { Array(3).values().map(fn); }",
  "function run(String) { String(value).matchAll(pattern).map(fn); }",
  "function run(String) { new String(value).matchAll(pattern).map(fn); }",
  "let it = ''; it &&= [].values(); it.map(fn);",
  "let it = ''; it ??= [].values(); it.map(fn);",
  "let it = 'text'; it ||= [].values(); it.map(fn);",
  "let it = new String(''); it ||= [].values(); it.map(fn);",
  "let it = String(value); it ||= [].values(); it.map(fn);",
  "let it = String(value); it &&= [].values(); it.map(fn);",
  "let arr = Array(3); arr = custom; arr.values().map(fn);",
  "let text = String(value); text = custom; text.matchAll(pattern).map(fn);",
  "[1].map(fn);",
  "const arr = [1]; arr.map(fn);",
  "const it = {map: fn}; it.map(fn);",
  "unknown.values().map(fn);",
  "function run(it) { it.map(fn); }",
  "function run(Iterator) { Iterator.from([]).map(fn); }",
  "function run(Map) { new Map().values().map(fn); }",
  "function run(Set) { new Set().values().map(fn); }",
  "function run(Uint8Array) { new Uint8Array(2).values().map(fn); }",
  "function run(Symbol) { 'abc'[Symbol.iterator]().map(fn); }",
  "let it = [].values(); it = custom; it.map(fn);",
  "let it = [].values(); if (flag) it = custom; it.map(fn);",
  "let it; if (flag) it = [].values(); it.map(fn);",
  "let it = [].values(); { const it = custom; it.map(fn); }",
  "let arr = []; arr = custom; arr.values().map(fn);",
  "let arr; if (flag) arr = []; else arr = custom; arr.values().map(fn);",
  "const holder = {}; holder.it = [].values(); holder[key] = custom; holder.it.map(fn);",
  "const holder = {}; holder.it = [].values(); delete holder.it; holder.it.map(fn);",
  "const it = Iterator.from([]).toArray(); it.map(fn);",
  "const it = [].values().reduce(fn, 0); it.map(fn);",
  "async function* gen() { yield 1; } gen().map(fn);",
  "function* gen() {} gen = custom; gen().map(fn);",
  "new WeakMap().values().map(fn);",
  "new WeakSet().values().map(fn);",
];

negative.forEach((code) => {
  test(`does not infer an iterator receiver: ${code}`, () => {
    assert.strictEqual(inspect(code).IteratorMap, false);
  });
});

test("Iterator.from has its own static feature and respects shadowing", () => {
  assert.strictEqual(inspect("Iterator.from([]);").IteratorFrom, true);
  assert.strictEqual(inspect("function run(Iterator) { Iterator.from([]); }").IteratorFrom, false);
});

test("checks the first iterator helper without inferring subsequent return types", () => {
  const found = inspect("Iterator.from([]).take(1).toArray().map(fn);");
  assert.strictEqual(found.IteratorTake, true);
  assert.strictEqual(found.IteratorToArray, false);
  assert.strictEqual(found.IteratorMap, false);
});

test("array and iterator flatMap remain distinct features", () => {
  const array = inspect("[1].flatMap(fn);");
  const iterator = inspect("[1].values().flatMap(fn);");
  assert.strictEqual(array.ArrayFlatMap, true);
  assert.strictEqual(array.IteratorFlatMap, false);
  assert.strictEqual(iterator.ArrayFlatMap, false);
  assert.strictEqual(iterator.IteratorFlatMap, true);
});

test("ignores Map and WeakMap assignments in branches", () => {
  const code =
    "let map; if (flag) map = new Map(); else map = new WeakMap(); map.getOrInsert(key, value); map.values().map(fn);";
  const found = inspect(code);
  assert.strictEqual(found.MapGetOrInsert, false);
  assert.strictEqual(found.IteratorMap, false);
});
