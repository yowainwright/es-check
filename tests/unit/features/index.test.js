const { describe, it, test } = require("node:test");
const assert = require("node:assert/strict");
const acorn = require("acorn");
const { parse } = require("../../helpers");
const { detectFeatures } = require("../../../lib/detector");
const { detectFeaturesFromAST } = require("../../../lib/features");

describe("detectFeaturesFromAST()", () => {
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

  it("should not detect assigned globals as unsupported global references", () => {
    const ast = parse("Proxy = function(target) { return target; }; new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect sequence-assigned globals as unsupported global references", () => {
    const ast = parse("(Proxy = function() {}), new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect block-assigned globals as unsupported global references", () => {
    const ast = parse("{ Proxy = function() {}; } new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect array-destructured globals as unsupported global references", () => {
    const ast = parse("[Proxy] = shims; new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect object-destructured globals as unsupported global references", () => {
    const ast = parse("({ Proxy } = shims); new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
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

  it("should not detect try-assigned globals as unsupported global references", () => {
    const ast = parse("try { Proxy = function() {}; } finally {} new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect for-init-assigned globals as unsupported global references", () => {
    const ast = parse("for (Proxy = function() {}; false;) {} new Proxy(target, handler);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect for-init-assigned globals in loop bodies", () => {
    const ast = parse("for (Proxy = function() {}; ready; tick()) { new Proxy(target, handler); }");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
  });

  it("should not detect switch-assigned globals as unsupported global references", () => {
    const ast = parse(
      "switch (kind) { default: Proxy = function() {}; } new Proxy(target, handler);",
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Proxy, false);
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

  it("should not detect typeof global guards as global references", () => {
    const ast = parse('typeof Promise !== "undefined";');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Promise, false);
  });

  it("should not detect Babel typeof helper guards as global references", () => {
    const ast = parse(`
        function _typeof(obj) {
          "@babel/helpers - typeof";
          return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator
            ? function(obj) { return typeof obj; }
            : function(obj) {
              return obj && "function" == typeof Symbol && obj.constructor === Symbol
                && obj !== Symbol.prototype ? "symbol" : typeof obj;
            }, _typeof(obj);
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Symbol, false);
  });

  it("should not detect regenerator typeof ternary guards as global references", () => {
    const ast = parse('var $Symbol = typeof Symbol === "function" ? Symbol : {};');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Symbol, false);
  });

  it("should not detect if-statement typeof guards as global references", () => {
    const ast = parse('if (typeof Reflect !== "undefined") { Reflect.get(a, b); }');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should detect globals in disjunctive typeof guards", () => {
    const ast = parse('if (fallback || typeof Reflect !== "undefined") { Reflect.get(a, b); }');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should not detect globals in negative typeof or guards", () => {
    const ast = parse('typeof Reflect === "undefined" || Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should detect globals in member typeof or guards", () => {
    const ast = parse('typeof Reflect.get === "undefined" || Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should detect globals in positive typeof or guards", () => {
    const ast = parse('typeof Reflect !== "undefined" || Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should detect globals in compound false typeof or guards", () => {
    const ast = parse('(typeof Reflect === "undefined" && condition) || Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should not detect globals in compound true typeof and guards", () => {
    const ast = parse('(typeof Reflect !== "undefined" && condition) && Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should not detect globals in nested ternary typeof guards", () => {
    const ast = parse(
      'if (condition ? typeof Reflect !== "undefined" : false) { Reflect.get(a, b); }',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should not detect globals in negative typeof else guards", () => {
    const ast = parse(
      'if (typeof Reflect === "undefined") { installShim(); } else { Reflect.get(a, b); }',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should not detect globals in negative typeof ternary alternates", () => {
    const ast = parse('typeof Reflect === "undefined" ? installShim() : Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should detect unguarded methods on known iterator receivers", () => {
    const ast = parse("[1].values().map(f);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.IteratorMap, true);
  });

  it("should detect new globals read inside member typeof guards", () => {
    const ast = parse('typeof Iterator.prototype.map === "function" ? [1].values().map(f) : 0;');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Iterator, true);
    assert.strictEqual(result.IteratorMap, false);
  });

  it("should not detect globals in member typeof guards behind a global guard", () => {
    const ast = parse(
      'typeof Iterator !== "undefined" && typeof Iterator.prototype.map === "function" && [1].values().map(f);',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Iterator, false);
    assert.strictEqual(result.IteratorMap, false);
  });

  it("should detect globals read inside typeof member arguments", () => {
    const ast = parse('typeof Float16Array.prototype === "object";');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Float16Array, true);
  });

  it("should detect features behind member typeof guards on shadowed builtins", () => {
    const ast = parse(
      'function g(String) { return typeof String.prototype.isWellFormed === "function" ? s.isWellFormed() : 0; }',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.StringIsWellFormed, true);
  });

  ["export class", "export default class"].forEach((declaration) => {
    it(`keeps a literal string method visible when ${declaration} String shadows the built-in`, () => {
      const ast = parse(`
        ${declaration} String { isWellFormed() { return true } }
        if (typeof String.prototype.isWellFormed === "function") "hello".isWellFormed();
      `);
      assert.strictEqual(detectFeaturesFromAST(ast).StringIsWellFormed, true);
    });
  });

  [
    'function g(String) { return typeof String.prototype.isWellFormed === "function" && s.isWellFormed(); }',
    'function g(String) { return typeof String.prototype.isWellFormed !== "function" || s.isWellFormed(); }',
  ].forEach((code) => {
    it(`should detect features behind short-circuit guards on shadowed builtins: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result.StringIsWellFormed, true);
    });
  });

  it("should detect features behind member typeof guards on a different known receiver", () => {
    const ast = parse(
      'typeof Array.prototype.findLast === "function" ? new Int8Array(2).findLast(f) : 0;',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayFindLast, true);
  });

  it("reports findLast on conditional typed arrays despite an Array prototype guard", () => {
    const ast = parse(`
      const data = wide ? new Uint16Array(buf) : new Uint8Array(buf);
      if (typeof Array.prototype.findLast === "function") data.findLast(f);
    `);
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayFindLast, true);
  });

  it("should not detect features behind member typeof guards on a matching receiver", () => {
    const ast = parse('typeof Array.prototype.at === "function" ? [1, 2].at(-1) : 0;');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should detect map features behind Map guards on WeakMap receivers", () => {
    const ast = parse(
      'typeof Map.prototype.getOrInsert === "function" ? new WeakMap().getOrInsert(k, v) : 0;',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should not detect map features behind Map guards on Map receivers", () => {
    const ast = parse(
      'typeof Map.prototype.getOrInsert === "function" ? new Map().getOrInsert(k, v) : 0;',
    );
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  [
    "items.toSorted()",
    "items.slice().toSorted()",
    "box.items.toSorted()",
    "new Uint8Array(2).toSorted()",
  ].forEach((call) => {
    it(`requires an unambiguous Array receiver for ${call}`, () => {
      const ast = parse(`if (typeof Array.prototype.toSorted === "function") ${call};`);
      assert.strictEqual(detectFeaturesFromAST(ast).ArrayToSorted, true);
    });
  });

  [
    [
      "String",
      "isWellFormed",
      "StringIsWellFormed",
      [
        "``",
        "String.fromCharCode(65)",
        "String.fromCodePoint(65)",
        "RegExp.escape(name)",
        '"abc".replace("a", x)',
        '"abc".replaceAll(/a/g, x)',
        '("hi" + name)',
        "`hi`.trim().slice(1)",
      ],
      ["tag`hi`", "String.custom()", "value.trim()", "(1 + count)", '"abc".replace(custom, x)'],
    ],
    [
      "Promise",
      "finally",
      "PromiseFinally",
      [
        'Promise["resolve"](x).then(f).catch(g)',
        "Promise.reject(x)",
        "Promise.all(xs)",
        "Promise.race(xs)",
        "Promise.any(xs)",
        "Promise.allSettled(xs)",
        "Promise.try(f)",
        "Array.fromAsync(xs)",
        "Promise.withResolvers().promise",
        "new Promise(f).then(g)",
        "(async () => 1)()",
        'import("mod")',
      ],
      ["Promise.custom()", "Promise.withResolvers()", "value.then(f)", "(async function* () {})()"],
    ],
    [
      "ArrayBuffer",
      "transfer",
      "ArrayBufferTransfer",
      [
        "new ArrayBuffer(8).slice(1)",
        "new Uint8Array(4).buffer",
        "new Uint8Array([1, 2]).buffer",
        "new DataView(new ArrayBuffer(8)).buffer",
        "Uint8Array.of(1).buffer",
      ],
      [
        "new Uint8Array(shared).buffer",
        "new SharedArrayBuffer(8).slice(1)",
        "new DataView(shared).buffer",
      ],
    ],
  ].forEach(([builtin, method, feature, matching, uncertain]) => {
    const guard = `typeof ${builtin}.prototype.${method} === "function"`;
    [...matching, ...uncertain].forEach((receiver) => {
      const call = `${receiver}.${method}()`;
      it(`checks ${call} under the ${builtin} guard`, () => {
        const ast = parse(`if (${guard}) ${call};`);
        assert.strictEqual(detectFeaturesFromAST(ast)[feature], uncertain.includes(receiver));
        assert.strictEqual(detectFeaturesFromAST(parse(call))[feature], true);
      });
    });
  });

  it("does not use an earlier array assignment as proof inside a closure", () => {
    const ast = parse(`
      let items = [];
      const sort = () => typeof Array.prototype.toSorted === "function" && items.slice().toSorted();
      items = new Uint8Array(2);
      sort();
    `);
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayToSorted, true);
  });

  it("keeps an uncertain map call visible when the binding changes", () => {
    const ast = parse(`
      let cache = new Map();
      const read = () => typeof Map.prototype.getOrInsert === "function" && cache.getOrInsert(k, v);
      cache = new WeakMap();
      read();
    `);
    assert.strictEqual(detectFeaturesFromAST(ast).MapGetOrInsert, true);
  });

  it("should detect JSON source reads inside typeof", () => {
    const ast = parse("JSON.parse(text, (k, v, context) => typeof context.source);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.JSONParseSource, true);
  });

  [
    ['if ((typeof Reflect !== "undefined", ready)) Reflect.get(a, b);', "Reflect"],
    ['if (check(typeof Reflect !== "undefined")) Reflect.get(a, b);', "Reflect"],
    [
      'if ((typeof String.prototype.isWellFormed === "function", ready)) s.isWellFormed();',
      "StringIsWellFormed",
    ],
    [
      'if (check(typeof String.prototype.isWellFormed === "function")) s.isWellFormed();',
      "StringIsWellFormed",
    ],
  ].forEach(([code, feature]) => {
    it(`should detect features when the typeof check does not decide the branch: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result[feature], true);
    });
  });

  [
    ['if ((ok = typeof Reflect !== "undefined")) Reflect.get(a, b);', "Reflect"],
    ['var b = (a = typeof Reflect !== "undefined") ? Reflect.get(x, y) : 0;', "Reflect"],
    [
      'if ((native = typeof String.prototype.isWellFormed === "function")) s.isWellFormed();',
      "StringIsWellFormed",
    ],
  ].forEach(([code, feature]) => {
    it(`should not detect features guarded by an assigned typeof check: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result[feature], false);
    });
  });

  it("should detect globals behind compound-assigned typeof checks", () => {
    const ast = parse('if ((ok += typeof Reflect !== "undefined")) Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should not detect globals guarded by the last expression of a sequence", () => {
    const ast = parse('if ((setup(), typeof Reflect !== "undefined")) Reflect.get(a, b);');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, false);
  });

  it("should detect globals in negative typeof consequents", () => {
    const ast = parse('if (typeof Reflect === "undefined") { Reflect.get(a, b); }');
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.Reflect, true);
  });

  [
    'var a=typeof Float16Array>"u"?void 0:Float16Array;',
    'var a=typeof Float16Array<"u"?Float16Array:void 0;',
    'var a="u"<typeof Float16Array?void 0:Float16Array;',
    'var a="u">typeof Float16Array?Float16Array:void 0;',
    'typeof Float16Array>"u"||Float16Array;',
    'typeof Float16Array<"u"&&Float16Array;',
    'if(typeof Float16Array<"u"){Float16Array;}',
    "typeof Float16Array<`u`&&Float16Array;",
  ].forEach((code) => {
    it(`should not detect globals protected by minified guards: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result.Float16Array, false);
    });
  });

  [
    'typeof Float16Array>"u"?Float16Array:void 0;',
    'typeof Float16Array<"u"?void 0:Float16Array;',
    '"u"<typeof Float16Array?Float16Array:void 0;',
    '"u">typeof Float16Array?void 0:Float16Array;',
    'typeof Float16Array<"u"||Float16Array;',
    'typeof Float16Array>"u"&&Float16Array;',
    'typeof Float16Array>"a"?Float16Array:void 0;',
    'typeof Float16Array<"z"?Float16Array:void 0;',
    "typeof Float16Array<`${u}`&&Float16Array;",
    'typeof Float16Array.BYTES_PER_ELEMENT<"u"&&Float16Array;',
    'if((typeof Float16Array<"u")===false){Float16Array;}',
    'if(false===("u">typeof Float16Array)){Float16Array;}',
    'if((typeof Float16Array>"u")!==true){}else{Float16Array;}',
    'if((typeof Float16Array<"u")===condition){Float16Array;}',
  ].forEach((code) => {
    it(`should detect globals without a safe minified guard: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result.Float16Array, true);
    });
  });

  [
    ['(typeof Float16Array<"u")===true', true],
    ['(typeof Float16Array<"u")===false', false],
    ['(typeof Float16Array<"u")!==false', true],
    ['(typeof Float16Array<"u")!==true', false],
    ['(typeof Float16Array>"u")==false', true],
    ['(typeof Float16Array>"u")==true', false],
    ['(typeof Float16Array>"u")!=true', true],
    ['(typeof Float16Array>"u")!=false', false],
    ['true===("u">typeof Float16Array)', true],
    ['false===("u">typeof Float16Array)', false],
    ['false!==("u">typeof Float16Array)', true],
    ['true!==("u">typeof Float16Array)', false],
    ['false==("u"<typeof Float16Array)', true],
    ['true==("u"<typeof Float16Array)', false],
    ['true!=("u"<typeof Float16Array)', true],
    ['false!=("u"<typeof Float16Array)', false],
    ['((typeof Float16Array<"u")===false)===false', true],
    ['((typeof Float16Array<"u")===false)===true', false],
    ['(typeof Float16Array!=="undefined")===true', true],
    ['(typeof Float16Array==="function")===false', false],
  ].forEach(([condition, guardedBranch]) => {
    it(`should preserve both branches of boolean-wrapped guards: ${condition}`, () => {
      const consequent = parse(`if(${condition}){Float16Array;}`);
      const alternate = parse(`if(${condition}){}else{Float16Array;}`);
      assert.strictEqual(detectFeaturesFromAST(consequent).Float16Array, !guardedBranch);
      assert.strictEqual(detectFeaturesFromAST(alternate).Float16Array, guardedBranch);
    });
  });

  [
    [
      'typeof String.prototype.isWellFormed === "function" ? s.isWellFormed() : true;',
      "StringIsWellFormed",
    ],
    [
      'typeof Uint8Array.fromBase64 === "function" ? Uint8Array.fromBase64(x) : null;',
      "Uint8ArrayFromBase64",
    ],
    ['typeof Array.fromAsync === "function" ? Array.fromAsync(items) : null;', "ArrayFromAsync"],
    ['if (typeof Array.prototype.toSorted === "function") [1].toSorted();', "ArrayToSorted"],
    [
      'if (typeof Uint8Array.prototype.toSorted === "function") new Uint8Array(2).toSorted();',
      "ArrayToSorted",
    ],
    [
      'if (typeof WeakMap.prototype.getOrInsert === "function") new WeakMap().getOrInsert(k, v);',
      "MapGetOrInsert",
    ],
    [
      'if (typeof Array.prototype.toSorted === "function") Array.prototype.toSorted();',
      "ArrayToSorted",
    ],
    [
      'if (typeof String.prototype.isWellFormed === "function") { s.isWellFormed(); }',
      "StringIsWellFormed",
    ],
    [
      'if (typeof Uint8Array.fromBase64 === "undefined") { shim(); } else { Uint8Array.fromBase64(x); }',
      "Uint8ArrayFromBase64",
    ],
    [
      'typeof Uint8Array.fromBase64 === "function" && Uint8Array.fromBase64(x);',
      "Uint8ArrayFromBase64",
    ],
    ['typeof Uint8Array.fromBase64<"u"&&Uint8Array.fromBase64(x);', "Uint8ArrayFromBase64"],
    [
      'typeof String.prototype["isWellFormed"] === "function" ? s.isWellFormed() : true;',
      "StringIsWellFormed",
    ],
    [
      'var f=typeof String.prototype.isWellFormed=="function"?e=>e.isWellFormed():e=>!r.test(e);',
      "StringIsWellFormed",
    ],
    ['typeof Symbol.dispose === "symbol" ? o[Symbol.dispose]() : 0;', "SymbolDispose"],
    ["typeof String.prototype.isWellFormed==`function`?s.isWellFormed():0;", "StringIsWellFormed"],
    ["typeof Float16Array<`u`&&Float16Array;", "Float16Array"],
  ].forEach(([code, feature]) => {
    it(`should not detect features behind member typeof guards: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result[feature], false);
    });
  });

  [
    [
      'if (typeof Array.prototype.toSorted === "function") { const items = []; items.toSorted(); }',
      "ArrayToSorted",
    ],
    [
      'if (typeof String.prototype.isWellFormed === "function") [1].isWellFormed();',
      "StringIsWellFormed",
    ],
    ['if (typeof Set.prototype.union === "function") set.union(other);', "SetUnion"],
    [
      'typeof String.prototype.isWellFormed === "function" ? 0 : 1; s.isWellFormed();',
      "StringIsWellFormed",
    ],
    ['typeof String.prototype.at === "function" ? arr.findLast(f) : 0;', "ArrayFindLast"],
    [
      'if (typeof Array.prototype.toSorted === "function") { const Array = other; Array.prototype.toSorted(); }',
      "ArrayToSorted",
    ],
    ["typeof Float16Array<`${u}`&&Float16Array;", "Float16Array"],
    [
      'typeof Uint8Array.prototype.fromBase64 === "function" ? Uint8Array.fromBase64(x) : 0;',
      "Uint8ArrayFromBase64",
    ],
    [
      'typeof Uint8Array.fromBase64 !== "undefined" || Uint8Array.fromBase64(x);',
      "Uint8ArrayFromBase64",
    ],
    [
      'if (typeof Uint8Array.fromBase64 === "undefined") { Uint8Array.fromBase64(x); }',
      "Uint8ArrayFromBase64",
    ],
    [
      'typeof JSON.parse === "function" ? JSON.parse(t, (k, v, { source }) => source) : 0;',
      "JSONParseSource",
    ],
    [
      'const native = typeof Uint8Array.fromBase64 === "function"; native ? Uint8Array.fromBase64(x) : 0;',
      "Uint8ArrayFromBase64",
    ],
    [
      'function read(x){return Uint8Array.fromBase64(x)} if(typeof Uint8Array.fromBase64 === "function") read(x);',
      "Uint8ArrayFromBase64",
    ],
    [
      'if (typeof Uint8Array.fromBase64 === "function") Uint8Array.fromHex(x);',
      "Uint8ArrayFromHex",
    ],
  ].forEach(([code, feature]) => {
    it(`should detect features outside member typeof guards: ${code}`, () => {
      const result = detectFeaturesFromAST(parse(code));
      assert.strictEqual(result[feature], true);
    });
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
    const ast = parse("items.group(x => x.type)");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeGroup, true);
  });

  it("should detect ArrayPrototypeGroupToMap", () => {
    const ast = parse("items.groupToMap(x => x.type)");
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

  it("should detect Map upsert methods on assigned member receivers", () => {
    const ast = parse(`
        class Cache {
          get(key, value) {
            this.items = new Map();
            return this.items.getOrInsert(key, value);
          }
        }

        const holder = {};
        holder.registry = new WeakMap();
        holder.registry.getOrInsertComputed(key, () => value);
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
    assert.strictEqual(result.MapGetOrInsertComputed, true);
  });

  it("should detect Map upsert methods on class field receivers", () => {
    const ast = parse(`
        class Cache {
          items = new Map();

          get(key, value) {
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should detect Map upsert methods on constructor receiver assignments", () => {
    const ast = parse(`
        class Cache {
          constructor() {
            this.items = new Map();
          }

          get(key, value) {
            return this.items.getOrInsert(key, value);
          }
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should detect class field Map receivers before their declaration", () => {
    const ast = parse(`
        class Cache {
          get(key, value) {
            return this.items.getOrInsert(key, value);
          }

          items = new Map();
        }
      `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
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

  it("detects .at() on the rest element of an array pattern", () => {
    const ast = parse("const [first, ...tail] = values; tail.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, true);
  });

  it("detects .at() on a captured const rest array", () => {
    const ast = parse("const { data: [...tail] } = source; const last = () => tail.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, true);
  });

  it("keeps rest assignments inside defaults and computed keys mutable", () => {
    const declarations = [
      "const [value = ([...items] = source)] = [];",
      "const { [([...items] = source, key)]: value } = data;",
    ];
    declarations.forEach((declaration) => {
      const ast = parse(`
        let items;
        ${declaration}
        const last = () => items.at(-1);
        items = { at() {} };
        last();
      `);
      assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false, declaration);
    });
  });

  it("detects .at() on a rest array in a destructured parameter", () => {
    const ast = parse("const last = ([, ...tail]) => tail.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, true);
  });

  it("detects .at() on a rest array in a catch binding", () => {
    const ast = parse("try { run(); } catch ([...errors]) { errors.at(-1); }");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, true);
  });

  it("does not treat object rest properties as arrays", () => {
    const ast = parse("const { ...items } = { at() {} }; items.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("accepts a custom .at() after a rest parameter is reassigned", () => {
    const ast = parse("function last(...items) { items = { at() {} }; return items.at(-1); }");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("detects a rest array read by a later parameter default", () => {
    const ast = parse("function last([[...items], value = items.at(-1)]) { return value; }");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, true);
  });

  it("evaluates the source before assigning the rest array", () => {
    const ast = parse("let items = { at() { return [1]; } }; [...items] = items.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(ast).ArrayPrototypeAt, false);
  });

  it("uses the last binding when a destructuring assignment repeats a target", () => {
    const restLast = parse("let items; [items, ...items] = [1, 2]; items.at(-1);");
    const restFirst = parse("let items; [[...items], items] = [[1], { at() {} }]; items.at(-1);");
    assert.strictEqual(detectFeaturesFromAST(restLast).ArrayPrototypeAt, true);
    assert.strictEqual(detectFeaturesFromAST(restFirst).ArrayPrototypeAt, false);
  });

  it("preserves a later default's reassignment of a rest array", () => {
    const pattern = "[[...items], ignored = (items = { at() {} })]";
    const cases = [
      `let ${pattern} = [[1]]; items.at(-1);`,
      `let items, ignored; ${pattern} = [[1]]; items.at(-1);`,
      `for (let ${pattern} of [[[1]]]) items.at(-1);`,
      `try { run(); } catch (${pattern}) { items.at(-1); }`,
    ];
    cases.forEach((code) => {
      assert.strictEqual(detectFeaturesFromAST(parse(code)).ArrayPrototypeAt, false, code);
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

  it("detects .at() on captured const arrays and arrays assigned inside the function", () => {
    const cases = [
      "const ids = [1]; const read = () => ids.at(0); read();",
      "function read() { let ids = [1]; return ids.at(0); }",
      "let ids; function read() { ids = [1]; return ids.at(0); }",
      "let ids = []; function read() { if (a) ids = [1]; else ids = [2]; return ids.at(0); }",
    ];
    cases.forEach((code) => {
      assert.strictEqual(detectFeaturesFromAST(parse(code)).ArrayPrototypeAt, true, code);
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

  it("keeps iterator and Set checks unchanged for a captured array", () => {
    const ast = parse(`
      let mySet = [1];
      const read = () => mySet.values().map(fn);
      const combine = () => mySet.union(other);
    `);
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.IteratorMap, true);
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
  ["JSON.parse(text, (k, v, c, read = () => c.source) => read());", true],
  ["JSON.parse(text, (k, v, c, raw = c.source) => { c = custom; return raw; });", true],
  ["JSON.parse(text, (k, v, c, raw = (c ||= custom)) => c.source);", true],
  ["JSON.parse(text, (k, v, c, raw = (c = custom)) => c.source);", false],
  ["JSON.parse(text, (k, v, c, raw = (c = custom, c.source)) => raw);", false],
  ["JSON.parse(text, (k, v, c, raw = custom.source) => raw);", false],
  ["function f(JSON) { JSON.parse(text, (k, v, c, raw = c.source) => raw); }", false],
  ["JSON.parse(text, (k, v, c) => c.source);", true],
  ["JSON.parse(text, function (k, v, c) { return c['source']; });", true],
  ["JSON.parse(text, (k, v, {source}) => source);", true],
  ["JSON.parse(text, (k, v, {source: raw} = {}) => raw);", true],
  ["JSON.parse(text, (k, v, c) => { const alias = c; return alias.source; });", true],
  ["JSON.parse(text, (k, v, c) => { const {source} = c; return source; });", true],
  ["JSON.parse(text, (k, v, c) => () => c.source);", true],
  ["JSON.parse(text, (k, v, c) => { if (flag) c = custom; return c.source; });", false],
  ["JSON.parse(text, (k, v, c) => { c = custom; return c.source; });", false],
  ["JSON.parse(text, (k, v, c) => ((c) => c.source)(custom));", false],
  ["JSON.parse(text, (k, v, c) => v);", false],
  ["JSON.parse(text, (k, v) => v.source);", false],
  ["JSON.parse(text);", false],
  ["function f(JSON) { JSON.parse(text, (k, v, c) => c.source); }", false],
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
  ["Uint8Array.of(1).map(fn).slice().subarray().toHex();", true],
  ["new Uint8Array(4).toReversed().toSorted().with(0, 1).toHex();", true],
  ["new Uint8Array(4).fill(1).reverse().sort().copyWithin(0, 0).toHex();", true],
  [
    "let bytes; if (flag) bytes = new Uint8Array(1); else bytes = new Uint8Array(2); bytes.toHex();",
    true,
  ],
  ["const holder = {}; holder.bytes = new Uint8Array(1); holder.bytes.toHex();", true],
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
  ["Temporal", "if (typeof Temporal !== 'undefined') Temporal.Now.instant();"],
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
  test(`ES2027 iterator results remain known receivers: ${code}`, () => {
    assert.equal(detectFeaturesFromAST(parse(code, "module", 2027), code).IteratorIncludes, true);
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

const cases = [
  [
    "loop-condition closures observe receivers initialized by updates",
    true,
    (Map, call) =>
      `let cache; for (; inspect(() => cache.${call}(key, value)); cache = new ${Map}()) {}`,
  ],
  [
    "loop-condition closures retain features before receiver invalidation",
    true,
    (Map, call) =>
      `let cache = new ${Map}(); for (; inspect(() => cache.${call}(key, value)); cache = custom) {}`,
  ],
  [
    "loop-condition closures do not infer custom receivers",
    false,
    (Map, call) =>
      `let cache = custom; for (; inspect(() => cache.${call}(key, value)); cache = other) {}`,
  ],
  [
    "cached loop conditions replay static-block initialization",
    true,
    (
      Map,
      call,
    ) => `let cache; for (; class { static { cache = new ${Map}(); } };) { cache = custom; }
      cache.${call}(key, value);`,
  ],
  [
    "cached loop conditions replay static-block invalidation",
    false,
    (
      Map,
      call,
    ) => `let cache = new ${Map}(); for (; class { static { cache = custom; } };) { cache = new ${Map}(); }
      cache.${call}(key, value);`,
  ],
  [
    "callees initialize receivers before arguments",
    true,
    (Map, call) => `let cache; (cache = new ${Map}(), use)(cache.${call}(key, value));`,
  ],
  [
    "callees invalidate receivers before arguments",
    false,
    (Map, call) => `let cache = new ${Map}(); (cache = custom, use)(cache.${call}(key, value));`,
  ],
  [
    "constructors evaluate callees before arguments",
    true,
    (Map, call) => `let cache; new (cache = new ${Map}(), Wrapper)(cache.${call}(key, value));`,
  ],
  [
    "arguments cannot initialize a receiver used by the callee",
    false,
    (Map, call) => `let cache; use[cache.${call}(key, value)](cache = new ${Map}());`,
  ],
  [
    "tags initialize receivers before substitutions",
    true,
    (Map, call) => `let cache; (cache = new ${Map}(), tag)\`\${cache.${call}(key, value)}\`;`,
  ],
  [
    "for conditions restore receivers after body writes",
    true,
    (Map, call) => `let cache; for (; (cache = new ${Map}(), running);) { cache = custom; }
      cache.${call}(key, value);`,
  ],
  [
    "for conditions restore receivers after updates and continues",
    true,
    (Map, call) => `let cache; outer: for (; (cache = new ${Map}(), running); cache = custom) {
      continue outer;
    } cache.${call}(key, value);`,
  ],
  [
    "for conditions invalidate receivers after updates",
    false,
    (
      Map,
      call,
    ) => `let cache = new ${Map}(); for (; (cache = custom, running); cache = new ${Map}()) {}
      cache.${call}(key, value);`,
  ],
  [
    "breaks bypass the next for condition",
    false,
    (Map, call) => `let cache; for (; (cache = new ${Map}(), running);) { cache = custom; break; }
      cache.${call}(key, value);`,
  ],
  [
    "literal computed methods match Map receivers",
    true,
    (Map, call) => `const cache = new ${Map}(); cache["${call}"](key, value);`,
  ],
  [
    "computed identifiers are not method names",
    false,
    (Map, call) => `const cache = new ${Map}(); const ${call} = "get"; cache[${call}](key);`,
  ],
  [
    "dynamic writes invalidate member receivers",
    false,
    (Map, call) => `const holder = {}; holder.items = new ${Map}(); holder[key] = custom;
      holder.items.${call}(key, value);`,
  ],
  [
    "dynamic deletes invalidate member receivers",
    false,
    (Map, call) => `const holder = {}; holder.items = new ${Map}(); delete holder[key];
      holder.items.${call}(key, value);`,
  ],
  [
    "nested dynamic writes invalidate descendant receivers",
    false,
    (Map, call) => `const holder = {}; holder.branch = {}; holder.branch.items = new ${Map}();
      holder[key].items = custom; holder.branch.items.${call}(key, value);`,
  ],
  [
    "dynamic writes do not change the object itself into a non-Map",
    true,
    (Map, call) => `const cache = new ${Map}(); cache[key] = custom; cache.${call}(key, value);`,
  ],
  [
    "dynamic writes preserve unrelated roots",
    true,
    (Map, call) => `const holder = {}; holder.items = new ${Map}(); const other = {};
      other[key] = custom; holder.items.${call}(key, value);`,
  ],
  [
    "static sibling writes preserve receivers",
    true,
    (Map, call) => `const holder = {}; holder.items = new ${Map}(); holder["other"] = custom;
      holder.items.${call}(key, value);`,
  ],
  [
    "shadowed dynamic writes preserve outer receivers",
    true,
    (Map, call) => `const holder = {}; holder.items = new ${Map}();
      { const holder = {}; holder[key] = custom; } holder.items.${call}(key, value);`,
  ],
  [
    "catch defaults cannot definitely initialize receivers",
    false,
    (Map, call) => `let cache; try { throw input; } catch ({item = (cache = new ${Map}())}) {}
      cache.${call}(key, value);`,
  ],
  [
    "catch defaults can invalidate receivers",
    false,
    (
      Map,
      call,
    ) => `let cache = new ${Map}(); try { throw input; } catch ({item = (cache = custom)}) {}
      cache.${call}(key, value);`,
  ],
  [
    "assignment RHS runs before the write",
    true,
    (Map, call) => `
    let cache = new ${Map}(); cache = cache.${call}(key, value);
  `,
  ],
  [
    "uncalled functions cannot invalidate outer receivers",
    true,
    (Map, call) => `
    let cache = new ${Map}(); function reset() { cache = custom; }
    cache.${call}(key, value);
  `,
  ],
  [
    "uncalled functions cannot establish outer receivers",
    false,
    (Map, call) => `
    let cache = custom; function reset() { cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "constructor parameters shadow built-ins",
    false,
    (Map, call) => `
    class Cache {
      constructor(${Map}) { this.items = new ${Map}(); }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "constructor local bindings shadow built-ins",
    false,
    (Map, call) => `
    class Cache {
      constructor() { const ${Map} = Custom; this.items = new ${Map}(); }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "named class expressions shadow built-ins",
    false,
    (Map, call) => `
    const Cache = class ${Map} {
      get() { const cache = new ${Map}(); return cache.${call}(key, value); }
      ${call}() {}
    };
  `,
  ],
  [
    "constructor facts reach methods before the constructor",
    true,
    (Map, call) => `
    class Cache {
      get() { return this.items.${call}(key, value); }
      constructor() { this.items = new ${Map}(); }
    }
  `,
  ],
  [
    "static fields reach static methods regardless of order",
    true,
    (Map, call) => `
    class Cache {
      static get() { return this.items.${call}(key, value); }
      static items = new ${Map}();
    }
  `,
  ],
  [
    "instance facts do not reach static methods",
    false,
    (Map, call) => `
    class Cache {
      items = new ${Map}(); static items = custom;
      static get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "static facts do not reach instance methods",
    false,
    (Map, call) => `
    class Cache {
      static items = new ${Map}();
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "static blocks update static receiver facts",
    false,
    (Map, call) => `
    class Cache {
      static items = new ${Map}(); static { this.items = custom; }
      static get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "conditional constructor writes invalidate method receivers",
    false,
    (Map, call) => `
    class Cache {
      constructor(enabled) {
        this.items = new ${Map}(); if (enabled) { this.items = custom; }
      }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "conditional constructor initialization is not definite",
    false,
    (Map, call) => `
    class Cache {
      constructor(enabled) { if (enabled) { this.items = new ${Map}(); } }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "constructor writes after return cannot establish facts",
    false,
    (Map, call) => `
    class Cache {
      constructor() { this.items = custom; return; this.items = new ${Map}(); }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "constructor early return paths contribute receiver state",
    false,
    (Map, call) => `
    class Cache {
      constructor(enabled) {
        this.items = custom; if (enabled) return; this.items = new ${Map}();
      }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "field initializers run before constructor writes",
    true,
    (Map, call) => `
    class Cache {
      items = new ${Map}(); value = this.items.${call}(key, value);
      constructor() { this.items = custom; }
    }
  `,
  ],
  [
    "fields run before constructors regardless of source order",
    true,
    (Map, call) => `
    class Cache {
      constructor() { this.items.${call}(key, value); }
      items = new ${Map}();
    }
  `,
  ],
  [
    "uninitialized duplicate fields clear earlier facts",
    false,
    (Map, call) => `
    class Cache {
      items = new ${Map}(); items;
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "nested classes do not inherit outer this facts",
    false,
    (Map, call) => `
    class Outer {
      items = new ${Map}();
      make() { return class Inner { get() { return this.items.${call}(key, value); } }; }
    }
  `,
  ],
  [
    "ordinary functions do not inherit outer this facts",
    false,
    (Map, call) => `
    class Cache {
      items = new ${Map}();
      make() { return function get() { return this.items.${call}(key, value); }; }
    }
  `,
  ],
  [
    "arrow functions retain lexical this facts",
    true,
    (Map, call) => `
    class Cache {
      items = new ${Map}();
      make() { return () => this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "method writes do not run while visiting sibling methods",
    true,
    (Map, call) => `
    class Cache {
      items = new ${Map}(); reset() { this.items = custom; }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "nested conditional writes reach the declaring scope",
    false,
    (Map, call) => `
    let cache = new ${Map}(); if (a) { if (b) { cache = custom; } }
    cache.${call}(key, value);
  `,
  ],
  [
    "block boundaries preserve conditional invalidations",
    false,
    (Map, call) => `
    let cache = new ${Map}(); { if (a) { cache = custom; } }
    cache.${call}(key, value);
  `,
  ],
  [
    "nested blocks update branch-local receivers",
    false,
    (Map, call) => `
    if (a) { let cache = new ${Map}(); { cache = custom; } cache.${call}(key, value); }
  `,
  ],
  [
    "nested shadowed writes preserve the outer receiver",
    true,
    (Map, call) => `
    const cache = new ${Map}();
    if (a) { let cache = new ${Map}(); if (b) { cache = custom; } }
    cache.${call}(key, value);
  `,
  ],
  [
    "replacing roots invalidates member receivers",
    false,
    (Map, call) => `
    let holder = {}; holder.items = new ${Map}(); holder = { items: custom };
    holder.items.${call}(key, value);
  `,
  ],
  [
    "replacing intermediate members invalidates descendants",
    false,
    (Map, call) => `
    const holder = { state: {} }; holder.state.items = new ${Map}();
    holder.state = { items: custom }; holder.state.items.${call}(key, value);
  `,
  ],
  [
    "member receivers can be established after replacing roots",
    true,
    (Map, call) => `
    let holder = {}; holder.items = new ${Map}(); holder = {};
    holder.items = new ${Map}(); holder.items.${call}(key, value);
  `,
  ],
  [
    "member invalidation does not match sibling prefixes",
    true,
    (Map, call) => `
    const holder = {}; holder.items = new ${Map}(); holder.item = custom;
    holder.items.${call}(key, value);
  `,
  ],
  [
    "destructuring assignments invalidate receivers",
    false,
    (Map, call) => `
    let cache = new ${Map}(); [cache] = [custom]; cache.${call}(key, value);
  `,
  ],
  [
    "object destructuring invalidates member receivers",
    false,
    (Map, call) => `
    const holder = {}; holder.items = new ${Map}();
    ({ cache: holder.items } = custom); holder.items.${call}(key, value);
  `,
  ],
  [
    "repeated var initializers invalidate receivers",
    false,
    (Map, call) => `
    var cache = new ${Map}(); var cache = custom; cache.${call}(key, value);
  `,
  ],
  [
    "var redeclarations without initializers preserve receivers",
    true,
    (Map, call) => `
    var cache = new ${Map}(); var cache; cache.${call}(key, value);
  `,
  ],
  [
    "for-of overwrites an existing receiver",
    false,
    (Map, call) => `
    let cache = new ${Map}(); for (cache of values) { cache.${call}(key, value); }
  `,
  ],
  [
    "for updates run after the body",
    true,
    (Map, call) => `
    let cache = new ${Map}();
    for (let i = 0; i < 1; cache = custom) { cache.${call}(key, value); i++; }
  `,
  ],
  [
    "for initialization runs even when the loop does not",
    true,
    (Map, call) => `
    let cache; for (cache = new ${Map}(); false;) {} cache.${call}(key, value);
  `,
  ],
  [
    "while bodies do not establish definite outer receivers",
    false,
    (Map, call) => `
    let cache = custom; while (enabled) { cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "nullish branches do not establish definite receivers",
    false,
    (Map, call) => `
    let cache = custom; enabled ?? (cache = new ${Map}()); cache.${call}(key, value);
  `,
  ],
  [
    "switch cases do not inherit state across breaks",
    false,
    (Map, call) => `
    let cache = custom;
    switch (value) {
      case 1: cache = new ${Map}(); break;
      case 2: cache.${call}(key, value);
    }
  `,
  ],
  [
    "switch cases retain their own assignments",
    true,
    (Map, call) => `
    let cache = custom;
    switch (value) { case 1: cache = new ${Map}(); cache.${call}(key, value); break; }
  `,
  ],
  [
    "default-only switches preserve definite assignments",
    true,
    (Map, call) => `
    let cache; switch (value) { default: cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "logical-or assignment preserves a known Map",
    true,
    (Map, call) => `
    let cache = new ${Map}(); cache ||= custom; cache.${call}(key, value);
  `,
  ],
  [
    "nullish assignment preserves a known Map",
    true,
    (Map, call) => `
    let cache = new ${Map}(); cache ??= custom; cache.${call}(key, value);
  `,
  ],
  [
    "logical-and assignment overwrites a known Map",
    false,
    (Map, call) => `
    let cache = new ${Map}(); cache &&= custom; cache.${call}(key, value);
  `,
  ],
  [
    "logical-and assignment can replace a Map with a Map",
    true,
    (Map, call) => `
    let cache = new ${Map}(); cache &&= new ${Map}(); cache.${call}(key, value);
  `,
  ],
  [
    "conditional logical assignment does not establish a Map",
    false,
    (Map, call) => `
    let cache = custom; cache ||= new ${Map}(); cache.${call}(key, value);
  `,
  ],
  [
    "arrow fields see later field initialization",
    true,
    (Map, call) => `
    class Cache {
      get = () => this.items.${call}(key, value);
      items = new ${Map}();
    }
  `,
  ],
  [
    "arrow fields see constructor receiver initialization",
    true,
    (Map, call) => `
    class Cache {
      get = () => this.items.${call}(key, value);
      constructor() { this.items = new ${Map}(); }
    }
  `,
  ],
  [
    "fallthrough states are not treated as switch exits",
    true,
    (Map, call) => `
    let cache = new ${Map}();
    switch (value) {
      case 1: cache = custom;
      case 2: cache = new ${Map}(); break;
    }
    cache.${call}(key, value);
  `,
  ],
  [
    "literal bracket writes invalidate dot receivers",
    false,
    (Map, call) => `
    const holder = {}; holder.items = new ${Map}(); holder["items"] = custom;
    holder.items.${call}(key, value);
  `,
  ],
  [
    "literal property names do not collide with member paths",
    false,
    (Map, call) => `
    const holder = { a: {} }; holder["a.b"] = new ${Map}();
    holder.a.b.${call}(key, value);
  `,
  ],
  [
    "private and public fields have separate receiver facts",
    false,
    (Map, call) => `
    class Cache {
      #items = new ${Map}(); items = custom;
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "both branches can establish the same receiver type",
    true,
    (Map, call) => `
    let cache; if (enabled) cache = new ${Map}(); else cache = new ${Map}();
    cache.${call}(key, value);
  `,
  ],
  [
    "returning branches do not erase continuing receiver initialization",
    true,
    (Map, call) => `
    function get(stop) {
      let cache; if (stop) return; else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "throwing branches do not erase continuing receiver initialization",
    true,
    (Map, call) => `
    function get(stop) {
      let cache; if (stop) throw new Error(); else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "returning alternate branches do not erase continuing receiver initialization",
    true,
    (Map, call) => `
    function get(enabled) {
      let cache; if (enabled) cache = new ${Map}(); else return;
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "throwing alternate branches do not erase continuing receiver initialization",
    true,
    (Map, call) => `
    function get(enabled) {
      let cache; if (enabled) cache = new ${Map}(); else throw new Error();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "returning writes do not invalidate the implicit continuing branch",
    true,
    (Map, call) => `
    function get(stop) {
      let cache = new ${Map}(); if (stop) { cache = custom; return; }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "nested unconditional exits do not erase the continuing branch",
    true,
    (Map, call) => `
    function get(stop, fail) {
      let cache;
      if (stop) { if (fail) throw new Error(); else { return; } }
      else { cache = new ${Map}(); }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "conditional returns retain reachable non-Map branches",
    false,
    (Map, call) => `
    function get(enabled, stop) {
      let cache;
      if (enabled) { cache = custom; if (stop) return; }
      else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "nested function returns do not terminate the containing branch",
    false,
    (Map, call) => `
    function get(enabled) {
      let cache;
      if (enabled) { cache = custom; function deferred() { return; } }
      else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "upserts in returning branches are still detected",
    true,
    (Map, call) => `
    function get(enabled) {
      if (enabled) { const cache = new ${Map}(); return cache.${call}(key, value); }
    }
  `,
  ],
  [
    "upserts in throwing branches are still detected",
    true,
    (Map, call) => `
    function get(enabled) {
      if (enabled) { const cache = new ${Map}(); throw cache.${call}(key, value); }
    }
  `,
  ],
  [
    "two exiting branches preserve receiver facts for syntactic checks",
    true,
    (Map, call) => `
    function get(stop) {
      const cache = new ${Map}(); if (stop) return; else throw new Error();
      cache.${call}(key, value);
    }
  `,
  ],
  [
    "caught throws retain paths that reach code after the catch",
    false,
    (Map, call) => `
    let cache;
    try { if (stop) throw new Error(); else cache = new ${Map}(); } catch {}
    cache.${call}(key, value);
  `,
  ],
  [
    "break branches retain paths that reach code after the loop",
    false,
    (Map, call) => `
    let cache;
    do { if (stop) break; else cache = new ${Map}(); } while (false);
    cache.${call}(key, value);
  `,
  ],
  [
    "finalizers retain receiver states from returning branches",
    false,
    (Map, call) => `
    function get(stop) {
      let cache;
      try { if (stop) return; else cache = new ${Map}(); }
      finally { cache.${call}(key, value); }
    }
  `,
  ],
  [
    "switch breaks retain paths that reach code after the switch",
    false,
    (Map, call) => `
    let cache;
    switch (value) { default: if (stop) break; else cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "labeled breaks retain paths that reach code after the label",
    false,
    (Map, call) => `
    let cache;
    done: { if (stop) break done; else cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "nested functions analyze their own exits inside enclosing try blocks",
    true,
    (Map, call) => `
    try {
      function get(stop) {
        let cache; if (stop) return; else cache = new ${Map}();
        return cache.${call}(key, value);
      }
    } catch {}
  `,
  ],
  [
    "exit joins do not affect subsequent branches outside their body",
    true,
    (Map, call) => `
    function get(stop) {
      try {} finally {}
      let cache; if (stop) return; else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "continue branches retain paths that reach code after the loop",
    false,
    (Map, call) => `
    let cache;
    do { if (stop) continue; else cache = new ${Map}(); } while (false);
    cache.${call}(key, value);
  `,
  ],
  [
    "for updates execute after continue",
    false,
    (Map, call) => `
    let cache = new ${Map}();
    for (let i = 0; i < 1; i++, cache = custom) { continue; }
    cache.${call}(key, value);
  `,
  ],
  [
    "for updates do not execute after break",
    true,
    (Map, call) => `
    let cache = new ${Map}();
    for (let i = 0; i < 1; cache = custom) { break; }
    cache.${call}(key, value);
  `,
  ],
  [
    "returning switch cases do not erase the default receiver",
    true,
    (Map, call) => `
    function get(stop) {
      let cache;
      switch (stop) { case true: return; default: cache = new ${Map}(); }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "caught throws can establish the continuing receiver",
    true,
    (Map, call) => `
    let cache;
    try { if (stop) throw 1; else cache = new ${Map}(); }
    catch { cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "returning catches do not erase successful try receivers",
    true,
    (Map, call) => `
    function get() {
      let cache;
      try { cache = new ${Map}(); } catch { return; }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "catch receivers include failures before initialization completes",
    false,
    (Map, call) => `
    let cache;
    try { cache = new ${Map}(); } catch {}
    cache.${call}(key, value);
  `,
  ],
  [
    "finalizers preserve continuing initialization after early return",
    true,
    (Map, call) => `
    function get(stop) {
      let cache;
      try { if (stop) return; else cache = new ${Map}(); } finally {}
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "conditional finalizer writes preserve an already initialized continuing receiver",
    true,
    (Map, call) => `
    function get(stop, reset) {
      let cache;
      try { if (stop) return; else cache = new ${Map}(); }
      finally { if (reset) cache = new ${Map}(); }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "finalizer writes invalidate continuing receivers",
    false,
    (Map, call) => `
    function get(stop) {
      let cache;
      try { if (stop) return; else cache = new ${Map}(); }
      finally { cache = custom; }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "finalizer breaks override returns and reach the enclosing label exit",
    false,
    (Map, call) => `
    function get(stop) {
      let cache;
      done: {
        try { if (stop) return; else cache = new ${Map}(); }
        finally { break done; }
      }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "nested finalizers retain thrown receiver states for an outer catch",
    true,
    (Map, call) => `
    let cache;
    try { try { throw 1; } finally { cache = new ${Map}(); } }
    catch { cache = new ${Map}(); }
    cache.${call}(key, value);
  `,
  ],
  [
    "constructor finalizer writes apply to early returns",
    true,
    (Map, call) => `
    class Cache {
      constructor(stop) { try { if (stop) return; } finally { this.items = new ${Map}(); } }
      get() { return this.items.${call}(key, value); }
    }
  `,
  ],
  [
    "break state is not overwritten by later loop statements",
    false,
    (Map, call) => `
    let cache;
    do { if (stop) break; cache = new ${Map}(); } while (false);
    cache.${call}(key, value);
  `,
  ],
  [
    "labeled continues still run loop updates",
    false,
    (Map, call) => `
    let cache = new ${Map}();
    outer: for (let i = 0; i < 1; i++, cache = custom) { continue outer; }
    cache.${call}(key, value);
  `,
  ],
  [
    "returning inner labels do not erase a continuing outer branch",
    true,
    (Map, call) => `
    function get(stop) {
      let cache;
      if (stop) { done: { return; } } else cache = new ${Map}();
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "return expressions can throw before returning",
    false,
    (Map, call) => `
    function get() {
      let cache = new ${Map}();
      try { return 1n + 1; } catch { cache = custom; }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "unresolved return values can reach a catch",
    false,
    (Map, call) => `
    function get() {
      let cache = new ${Map}();
      try { return missingValue; } catch { cache = custom; }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "do/while initializes a previously unknown continuing receiver",
    true,
    (Map, call) => `
    function get(stop) {
      let cache;
      do { if (stop) return; else cache = new ${Map}(); } while (false);
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "labels initialize a previously unknown continuing receiver",
    true,
    (Map, call) => `
    function get(stop) {
      let cache;
      done: { if (stop) throw 1; else cache = new ${Map}(); }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "finalizer returns do not erase the continuing receiver",
    true,
    (Map, call) => `
    function get(stop) {
      let cache = new ${Map}();
      try {} finally { if (stop) { cache = custom; return; } }
      return cache.${call}(key, value);
    }
  `,
  ],
  [
    "multiple labels route continues to the loop update",
    false,
    (Map, call) => `
    let cache = new ${Map}();
    outer: inner: for (let i = 0; i < 1; i++, cache = custom) { continue outer; }
    cache.${call}(key, value);
  `,
  ],
];

const exitContainers = [
  ["do/while", (body) => `do { ${body} } while (false);`],
  ["while", (body) => `while (enabled) { ${body} enabled = false; }`],
  ["for", (body) => `for (let i = 0; i < count; i++) { ${body} }`],
  ["for/in", (body) => `for (const name in values) { ${body} }`],
  ["for/of", (body) => `for (const item of values) { ${body} }`],
  ["switch", (body) => `switch (value) { default: ${body} }`],
  ["label", (body) => `done: { ${body} }`],
  ["try/finally", (body) => `try { ${body} } finally {}`],
  ["try/catch", (body) => `try { ${body} } catch (error) { throw error; }`],
];

const loopConditions = [
  ["arrow", (body) => `(() => { ${body} return running; })()`, (node) => node.callee.body.body[0]],
  [
    "function",
    (body) => `(function () { ${body} return running; })()`,
    (node) => node.callee.body.body[0],
  ],
  ["class", (body) => `class { static { ${body} } }`, (node) => node.body.body[0].body[0]],
];

const conditionalLoops = [
  ["for", (condition) => `for (; ${condition};) {}`],
  ["while", (condition) => `while (${condition}) {}`],
  ["do/while", (condition) => `do {} while (${condition});`],
];

function checkLoopTestVisits(code, depth, descend) {
  const ast = acorn.parse(code, { ecmaVersion: "latest" });
  let leaf = ast.body[0];
  Array.from({ length: depth }).forEach(() => {
    leaf = descend(leaf.test);
  });
  let visits = 0;
  Object.defineProperty(leaf, "type", {
    get() {
      visits += 1;
      assert.ok(visits < 1000, `Read the innermost condition node ${visits} times`);
      return "ExpressionStatement";
    },
  });
  const features = detectFeaturesFromAST(ast);
  assert.equal(features.ArrayFromAsync, true);
  assert.ok(visits > 0);
}

describe("Map receiver flow regressions", () => {
  conditionalLoops.forEach(([loopName, wrapLoop]) => {
    loopConditions.forEach(([conditionName, wrapCondition, descend]) => {
      [4, 8, 12].forEach((depth) => {
        it(`bounds ${depth} nested ${loopName} conditions containing ${conditionName} bodies`, () => {
          const code = Array.from({ length: depth }).reduce(
            (body) => wrapLoop(wrapCondition(body)),
            "Array.fromAsync([]);",
          );
          checkLoopTestVisits(code, depth, descend);
        });
      });
    });
  });

  it("does not replay nested finalizers for identical receiver states", () => {
    const depth = 10;
    const body = Array.from({ length: depth }).reduce(
      (inner) => `try { if (stop) return; } finally { ${inner} }`,
      "cache = new Map();",
    );
    const ast = acorn.parse(`function get(stop) { let cache; ${body} }`, { ecmaVersion: "latest" });
    let leaf = ast.body[0].body.body[1];
    while (leaf.type === "TryStatement") leaf = leaf.finalizer.body[0];
    let visits = 0;
    Object.defineProperty(leaf, "type", {
      get() {
        visits += 1;
        return "ExpressionStatement";
      },
    });
    detectFeaturesFromAST(ast);
    assert.ok(visits < 100, `Visited the innermost finalizer ${visits} times`);
  });

  it("reuses receiver analysis across distinct finalizer completion paths", () => {
    const body = Array.from({ length: 10 }).reduce(
      (inner) => `try { if (stop) { cache = custom; return; } else cache = new Map(); }
        finally { ${inner} }`,
      "cache = new Map();",
    );
    const ast = acorn.parse(`function get(stop) { let cache; ${body} }`, { ecmaVersion: "latest" });
    let leaf = ast.body[0].body.body[1];
    while (leaf.type === "TryStatement") leaf = leaf.finalizer.body[0];
    let visits = 0;
    Object.defineProperty(leaf, "type", {
      get() {
        visits += 1;
        return "ExpressionStatement";
      },
    });
    detectFeaturesFromAST(ast);
    assert.ok(visits < 300, `Visited the innermost finalizer ${visits} times`);
  });

  ["Map", "WeakMap"].forEach((constructor) => {
    ["getOrInsert", "getOrInsertComputed"].forEach((method) => {
      const feature = method === "getOrInsert" ? "MapGetOrInsert" : "MapGetOrInsertComputed";
      cases.forEach(([name, expected, source]) => {
        it(`${constructor}.${method} ${name}`, () => {
          const code = source(constructor, method);
          const ast = acorn.parse(code, { ecmaVersion: "latest", sourceType: "module" });
          assert.equal(detectFeaturesFromAST(ast)[feature], expected, code);
        });
      });
      exitContainers.forEach(([name, wrap]) => {
        ["return;", "throw 1;"].forEach((exit) => {
          [true, false].forEach((exitFirst) => {
            it(`${constructor}.${method} ${name} preserves receivers after ${exit} in branch ${exitFirst}`, () => {
              const exiting = `{ cache = custom; ${exit} }`;
              const continuing = `cache = new ${constructor}();`;
              const consequent = exitFirst ? exiting : continuing;
              const alternate = exitFirst ? continuing : exiting;
              const body = wrap(`if (stop) ${consequent} else ${alternate}`);
              const code = `function get(stop) {
                  let cache = new ${constructor}(); ${body}
                  return cache.${method}(key, value);
                }`;
              const ast = acorn.parse(code, { ecmaVersion: "latest" });
              assert.equal(detectFeaturesFromAST(ast)[feature], true, code);
              assert.throws(() => detectFeatures(code, 16, new Set(), { ast }), {
                features: [feature],
              });
              assert.deepEqual(
                detectFeatures(code, 17, new Set(), { ast }).unsupportedFeatures,
                [],
              );
            });
          });
        });
      });
    });
  });

  it("rejects the RHS upsert against ES2025 through the feature checker", () => {
    const code = "let map = new Map(); map = map.getOrInsert(key, value);";
    const ast = acorn.parse(code, { ecmaVersion: "latest" });
    assert.throws(() => detectFeatures(code, 16, new Set(), { ast }), {
      features: ["MapGetOrInsert"],
    });
  });

  ["return;", "throw new Error();"].forEach((exit) => {
    it(`rejects an upsert after ${exit} against ES2025 and accepts ES2026`, () => {
      const code = `function get(stop) {
        let cache; if (stop) { ${exit} } else cache = new Map();
        return cache.getOrInsert(key, value);
      }`;
      const ast = acorn.parse(code, { ecmaVersion: "latest" });
      assert.throws(() => detectFeatures(code, 16, new Set(), { ast }), {
        features: ["MapGetOrInsert"],
      });
      const result = detectFeatures(code, 17, new Set(), { ast });
      assert.deepEqual(result.unsupportedFeatures, []);
      assert.equal(result.foundFeatures.MapGetOrInsert, true);
    });
  });
});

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
  "[1, 2].sort().values().map(fn);",
  "[1, 2].reverse().values().map(fn);",
  "[1, 2].fill(0).values().map(fn);",
  "[1, 2].copyWithin(0, 1).values().map(fn);",
  "[1, 2].splice(0, 1).values().map(fn);",
  "const arr = [1, 2]; const alias = arr.sort(); alias.values().map(fn);",
  "Array(3).values().map(fn);",
  "Array().entries().map(fn);",
  "String(value).matchAll(pattern).map(fn);",
  "const text = String(value); text[Symbol.iterator]().map(fn);",
  "let it = ''; it ||= [].values(); it.map(fn);",
  "const empty = ''; let it = empty; it ||= [].values(); it.map(fn);",
  "const holder = {}; holder.it = ''; holder.it ||= [].values(); holder.it.map(fn);",
  "let it = ''; it &&= [].values(); it.matchAll(pattern).map(fn);",
  "let it = 'text'; it &&= [].values(); it.map(fn);",
  "let it = 'text'; it ||= [].values(); it.matchAll(pattern).map(fn);",
  "let it = new String(''); it &&= [].values(); it.map(fn);",
  "let it = new String(''); it ||= [].values(); it.matchAll(pattern).map(fn);",
  "let it = String(); it ||= [].values(); it.map(fn);",
  "let it = String(''); it ||= [].values(); it.map(fn);",
  "let it = String('text'); it &&= [].values(); it.map(fn);",
  "[1].values().map(fn);",
  "new Array(1).entries().map(fn);",
  "const arr = [1]; const it = arr.values(); it.map(fn);",
  "const it = Array.from([1]).keys(); it.map(fn);",
  "const it = new Uint8Array(2).values(); it.map(fn);",
  "let values; if (flag) values = new Int16Array(2); else values = new Uint16Array(2); values.slice().values().map(fn);",
  "let values; if (flag) values = new Int16Array(2); else values = new Uint16Array(2); values[Symbol.iterator]().map(fn);",
  "const it = new Set().values(); it.map(fn);",
  "const it = new Map().entries(); it.map(fn);",
  "const map = new Map(); map.values().map(fn);",
  "const it = 'abc'[Symbol.iterator](); it.map(fn);",
  "const it = 'abc'.matchAll(/a/g); it.map(fn);",
  "const it = Iterator.from([]); const alias = it; alias.map(fn);",
  "Iterator.from([]).filter(fn).take(2).drop(1).flatMap(fn).map(fn);",
  "const gen = function* () { yield 1; }; gen().map(fn);",
  "function* gen() { yield 1; } gen().map(fn);",
  "gen().map(fn); function* gen() { yield 1; }",
  "(function* () { yield 1; })().map(fn);",
  "let it; if (flag) it = [].values(); else it = new Set().values(); it.map(fn);",
  "let arr; if (flag) arr = []; else arr = [1]; arr.values().map(fn);",
  "const holder = {}; holder.it = [].values(); holder.it.map(fn);",
  "class C { constructor() { this.it = [].values(); } run() { this.it.map(fn); } }",
  "let it; do { it = [].values(); } while (flag); it.map(fn);",
  "let it; try { it = [].values(); } catch { it = new Set().values(); } it.map(fn);",
  "const it = [].values(); try { work(); } finally { it.map(fn); }",
];

positive.forEach((code) => {
  test(`recognizes an iterator receiver: ${code}`, () => {
    assert.strictEqual(inspect(code).IteratorMap, true);
  });
});

const negative = [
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

test("returning an array from a helper chain does not turn array.map into an iterator helper", () => {
  const found = inspect("Iterator.from([]).take(1).toArray().map(fn);");
  assert.strictEqual(found.IteratorTake, true);
  assert.strictEqual(found.IteratorToArray, true);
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

test("Map and WeakMap branch merges retain upsert detection without iterator inference", () => {
  const code =
    "let map; if (flag) map = new Map(); else map = new WeakMap(); map.getOrInsert(key, value); map.values().map(fn);";
  const found = inspect(code);
  assert.strictEqual(found.MapGetOrInsert, true);
  assert.strictEqual(found.IteratorMap, false);
});
