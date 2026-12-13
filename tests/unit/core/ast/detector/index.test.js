const { describe, it } = require("node:test");
const assert = require("node:assert");
const acorn = require("acorn");
const {
  detectFeaturesFromAST,
  detectInstalledPropertiesFromAST,
} = require("../../../../../lib/core/ast/detector");

const parse = (code) => acorn.parse(code, { ecmaVersion: 2025, sourceType: "module" });

const detectWithGuards = (ast) =>
  detectFeaturesFromAST(ast, undefined, undefined, { checkGuards: true });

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
    const result = detectWithGuards(ast);
    assert.strictEqual(result.IteratorMap, true);
  });

  it("should detect new globals read inside member typeof guards", () => {
    const ast = parse('typeof Iterator.prototype.map === "function" ? [1].values().map(f) : 0;');
    const result = detectWithGuards(ast);
    assert.strictEqual(result.Iterator, true);
    assert.strictEqual(result.IteratorMap, false);
  });

  it("should not detect globals in member typeof guards behind a global guard", () => {
    const ast = parse(
      'typeof Iterator !== "undefined" && typeof Iterator.prototype.map === "function" && [1].values().map(f);',
    );
    const result = detectWithGuards(ast);
    assert.strictEqual(result.Iterator, false);
    assert.strictEqual(result.IteratorMap, false);
  });

  it("should detect globals read inside typeof member arguments", () => {
    const ast = parse('typeof Float16Array.prototype === "object";');
    const result = detectWithGuards(ast);
    assert.strictEqual(result.Float16Array, true);
  });

  it("should detect features behind member typeof guards on shadowed builtins", () => {
    const ast = parse(
      'function g(String) { return typeof String.prototype.isWellFormed === "function" ? s.isWellFormed() : 0; }',
    );
    const result = detectWithGuards(ast);
    assert.strictEqual(result.StringIsWellFormed, true);
  });

  ["export class", "export default class"].forEach((declaration) => {
    it(`keeps a literal string method visible when ${declaration} String shadows the built-in`, () => {
      const ast = parse(`
        ${declaration} String { isWellFormed() { return true } }
        if (typeof String.prototype.isWellFormed === "function") "hello".isWellFormed();
      `);
      assert.strictEqual(detectWithGuards(ast).StringIsWellFormed, true);
    });
  });

  [
    'function g(String) { return typeof String.prototype.isWellFormed === "function" && s.isWellFormed(); }',
    'function g(String) { return typeof String.prototype.isWellFormed !== "function" || s.isWellFormed(); }',
  ].forEach((code) => {
    it(`should detect features behind short-circuit guards on shadowed builtins: ${code}`, () => {
      const result = detectWithGuards(parse(code));
      assert.strictEqual(result.StringIsWellFormed, true);
    });
  });

  it("should detect features behind member typeof guards on a different known receiver", () => {
    const ast = parse(
      'typeof Array.prototype.findLast === "function" ? new Int8Array(2).findLast(f) : 0;',
    );
    const result = detectWithGuards(ast);
    assert.strictEqual(result.ArrayFindLast, true);
  });

  it("should not detect features behind member typeof guards on a matching receiver", () => {
    const ast = parse('typeof Array.prototype.at === "function" ? [1, 2].at(-1) : 0;');
    const result = detectWithGuards(ast);
    assert.strictEqual(result.ArrayPrototypeAt, false);
  });

  it("should detect map features behind Map guards on WeakMap receivers", () => {
    const ast = parse(
      'typeof Map.prototype.getOrInsert === "function" ? new WeakMap().getOrInsert(k, v) : 0;',
    );
    const result = detectWithGuards(ast);
    assert.strictEqual(result.MapGetOrInsert, true);
  });

  it("should not detect map features behind Map guards on Map receivers", () => {
    const ast = parse(
      'typeof Map.prototype.getOrInsert === "function" ? new Map().getOrInsert(k, v) : 0;',
    );
    const result = detectWithGuards(ast);
    assert.strictEqual(result.MapGetOrInsert, false);
  });

  it("should detect JSON source reads inside typeof", () => {
    const ast = parse("JSON.parse(text, (k, v, context) => typeof context.source);");
    const result = detectWithGuards(ast);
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
      const ast = parse(code);
      assert.strictEqual(detectFeaturesFromAST(ast)[feature], true);
      assert.strictEqual(detectWithGuards(ast)[feature], true);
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
      const result = detectWithGuards(parse(code));
      assert.strictEqual(result[feature], false);
    });
  });

  it("should detect globals behind compound-assigned typeof checks", () => {
    const ast = parse('if ((ok += typeof Reflect !== "undefined")) Reflect.get(a, b);');
    assert.strictEqual(detectFeaturesFromAST(ast).Reflect, true);
    const result = detectWithGuards(ast);
    assert.strictEqual(result.Reflect, true);
  });

  it("should not detect globals guarded by the last expression of a sequence", () => {
    const ast = parse('if ((setup(), typeof Reflect !== "undefined")) Reflect.get(a, b);');
    assert.strictEqual(detectFeaturesFromAST(ast).Reflect, false);
    const result = detectWithGuards(ast);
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
      const result = detectWithGuards(parse(code));
      assert.strictEqual(result[feature], false);
    });
  });

  [
    [
      'typeof String.prototype.isWellFormed === "function" ? 0 : 1; s.isWellFormed();',
      "StringIsWellFormed",
    ],
    ['typeof String.prototype.at === "function" ? arr.findLast(f) : 0;', "ArrayFindLast"],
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
  ].forEach(([code, feature]) => {
    it(`should detect features outside member typeof guards: ${code}`, () => {
      const result = detectWithGuards(parse(code));
      assert.strictEqual(result[feature], true);
    });
  });

  const probe = 'typeof Uint8Array.fromBase64 === "function"';
  const call = "Uint8Array.fromBase64(text)";
  const declaration = `function decode(text) {return ${call}}`;
  [
    ["inline method check", `if (${probe}) ${call}`, false],
    ["saved check", `const ok = ${probe}; if (ok) ${call}`, false],
    ["reassigned check", `let ok = ${probe}; ok = true; if (ok) ${call}`, true],
    ["conditional write", `let ok=${probe}; if(flag) ok ||= true; if(ok) ${call}`, true],
    ["updated check", `let ok=${probe}; ok++; if(ok) ${call}`, true],
    ["destructured check", `let ok=${probe}; ({ok}=flags); if(ok) ${call}`, true],
    ["iteration write", `let ok=${probe}; for(ok of flags) if(ok) ${call}`, true],
    ["iteration var", `var ok=${probe}; for(var ok in flags) if(ok) ${call}`, true],
    ["duplicate var", `var ok=true; if(ok) ${call}; var ok=${probe}`, true],
    ["parameter before var", `function f(ok){if(ok) ${call}; var ok=${probe}} f(true)`, true],
    [
      "hoisted function before var",
      `function f(){if(ok) ${call}; function ok(){} var ok=${probe}} f()`,
      true,
    ],
    ["loop back edge", `let ok=${probe}; while(flag){if(ok) ${call}; ok=true}`, true],
    [
      "captured write",
      `let ok=${probe}; enable(); if(ok) ${call}; function enable(){ok=true}`,
      true,
    ],
    ["shadowed write", `let ok=${probe}; function f(ok){ok=true} if(ok) ${call}`, false],
    ["module block function", `var ok=${probe}; if(flag){function ok(){}} if(ok) ${call}`, false],
    ["copied stale check", `let ok=${probe}; ok=true; const copy=ok; if(copy) ${call}`, true],
    [
      "reassigned selection",
      `${declaration} var ok=${probe}; ok=true; ok ? decode : fallback`,
      true,
    ],
    [
      "check copied from a loop initializer",
      `for (var native=${probe}; false;) {} const ok=native; if(ok) ${call}`,
      false,
    ],
    [
      "later saved check",
      `function decode(text){if(ok) return ${call}; return fallback(text)} const ok=${probe}; export {decode}`,
      false,
    ],
    [
      "later exported check",
      `const decode=text=>ok ? ${call} : null; export const ok=${probe};`,
      false,
    ],
    [
      "later shadowed check",
      `function decode(text,ok){if(ok) return ${call}} const ok=${probe};`,
      true,
    ],
    [
      "uninitialized var check",
      `decode(); function decode(){if(!missing) ${call}} var missing=typeof Uint8Array.fromBase64==="undefined";`,
      true,
    ],
    ["reference before declaration", `if (${probe}) decode(text); ${declaration}`, false],
    ["late unguarded reference", `${declaration} if (${probe}) decode(text); decode(text);`, true],
    ["direct eval", `${declaration} if (${probe}) decode(text); eval("decode(text)");`, true],
    [
      "nested direct eval before declaration",
      `function run(src){eval(src)} ${declaration} if (${probe}) decode(text); run("decode(text)");`,
      true,
    ],
    [
      "eval with a shadowing parameter",
      `${declaration} if (${probe}) decode(text); function run(decode){eval("decode(text)")}`,
      false,
    ],
    [
      "indirect eval in a module",
      `${declaration} if (${probe}) decode(text); eval?.("decode(text)");`,
      false,
    ],
    ["an empty eval call", `${declaration} if (${probe}) decode(text); eval();`, false],
    [
      "direct eval with an inline feature check",
      `function decode(text){if (${probe}) ${call}} eval("decode(text)");`,
      false,
    ],
    ["exported saved guard", `export const ok = ${probe}; if (ok) ${call}`, false],
    [
      "conditional var initializer",
      `const a=typeof Uint8Array.fromBase64==="undefined"; if (flag) {var b=a} if (!b) ${call}`,
      true,
    ],
    [
      "default parameter lookup",
      `${declaration} if (${probe}) decode(text); function use(x=decode()){var decode=()=>1} use();`,
      true,
    ],
    [
      "deferred class field",
      `function factory(){return class { field = ${call} }} if (${probe}) factory()`,
      true,
    ],
    ["unreferenced function", declaration, true],
    ["exported function", `export ${declaration} if (${probe}) decode(text);`, true],
    [
      "recursive function",
      `function decode(){if (${probe}) decode(); ${call}} if (${probe}) decode();`,
      true,
    ],
    ["shadowed flag", `const ok=${probe}; function f(ok){if(ok) ${call}}`, true],
    ["shadowed declaration", `${declaration} function f(decode){if (${probe}) decode()}`, true],
  ].forEach(([name, code, guarded]) => {
    it(`checks ${name} in all guard modes`, () => {
      const ast = parse(code);
      assert.strictEqual(detectFeaturesFromAST(ast).Uint8ArrayFromBase64, true);
      assert.strictEqual(
        detectFeaturesFromAST(ast, "", undefined, { checkGuards: false }).Uint8ArrayFromBase64,
        true,
      );
      assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, guarded);
    });
  });

  it("isolates guard modes and their results when reusing one AST", () => {
    const ast = parse(`${declaration} const ok=${probe}; if (ok) decode(text);`);
    const modes = [{ checkGuards: true }, { checkGuards: false }, { checkGuards: true }, undefined];
    const results = modes.map((options) => detectFeaturesFromAST(ast, "", undefined, options));
    assert.deepStrictEqual(
      results.map((result) => result.Uint8ArrayFromBase64),
      [false, true, false, true],
    );
  });

  it("preserves an independent guard when a closure reads a reassigned check", () => {
    const ast = parse(`
      let ok = ${probe};
      const read = () => ok ? ${call} : null;
      ok = true;
      read();
      const safe = typeof Array.fromAsync === "function";
      if (safe) Array.fromAsync(items);
    `);
    const result = detectWithGuards(ast);
    assert.strictEqual(result.Uint8ArrayFromBase64, true);
    assert.strictEqual(result.ArrayFromAsync, false);
  });

  it("reports a script-global function called through a global object alias", () => {
    const code = `${declaration} const root=globalThis; if (${probe}) decode(text); root.decode(text);`;
    const ast = acorn.parse(code, { ecmaVersion: 2025, sourceType: "script" });
    assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, true);
  });

  const block = `{ ${declaration} if (${probe}) decode(text); }`;
  [
    ["module", "", "{ function decode() {} } decode(text);", true],
    ["script", '"use strict";', "{ function decode() {} } decode(text);", true],
    ["module", "", "switch (0) { case 0: function decode() {} } decode(text);", true],
    ["module", "", "{ function decode() {} decode(text); }", false],
    ["module", "", "decode(text); function decode() {}", false],
    ["module", "", "var decode = fallback; decode(text);", false],
    ["module", "", "class Codec { static { var decode; } } decode(text);", true],
    ["module", "", "class Codec { static { { var decode = fallback; } decode(text); } }", false],
  ].forEach(([sourceType, directive, body, reported]) => {
    it(`resolves decode in ${sourceType} for ${body}`, () => {
      const code = `${declaration} if (${probe}) decode(text); function run(){${directive}${body}} run();`;
      const ast = acorn.parse(code, { ecmaVersion: 2025, sourceType });
      assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, reported);
    });
  });
  const replaced = `var ok=${probe}; if(flag){function ok(){}} if(ok) ${call}`;
  [
    ["a block function replacing a script var", replaced, true],
    ["a block function replacing a local var", `function run(){${replaced}} run()`, true],
    ["a strict script var", `"use strict"; ${replaced}`, false],
    ["a shadowed script let", `let ok=${probe}; if(flag){function ok(){}} if(ok) ${call}`, false],
    ["an intervening let", `var ok=${probe}; {let ok; {function ok(){}}} if(ok) ${call}`, false],
    [
      "a simple catch binding",
      `var ok=${probe}; try{throw 1}catch(ok){{function ok(){}}} if(ok) ${call}`,
      true,
    ],
    [
      "a nested function scope",
      `var ok=${probe}; function f(){{function ok(){}}} f(); if(ok) ${call}`,
      false,
    ],
    ["an async block function", `var ok=${probe}; {async function ok(){}} if(ok) ${call}`, false],
    ["a generator block function", `var ok=${probe}; {function* ok(){}} if(ok) ${call}`, false],
    [
      "a switch function replacing a var",
      `var ok=${probe}; switch(x){case 1: function ok(){}} if(ok) ${call}`,
      true,
    ],
    ["an unguarded call outside a script block", `${block} decode(text)`, true],
    ["a block function called through the global object", `${block} globalThis.decode(text)`, true],
    ["a block function inside another function", `function run(){${block} decode(text)}`, true],
    [
      "a function declared inside a switch",
      `switch (x){case 1: ${declaration} if (${probe}) decode(text)} decode(text)`,
      true,
    ],
    ["a script block with only a guarded local call", block, true],
    [
      "a guard inside the block function",
      `{function decode(){if (${probe}) ${call}}} decode()`,
      false,
    ],
    ["a strict script block", `""; "use strict"; ${block}`, false],
    ["a strict function block", `function run(){"use strict"; ${block}}`, false],
    ["a class method block", `class C { run(){${block}} }`, false],
    [
      "a function body declaration",
      `function run(){${declaration} if (${probe}) decode(text); table[key]}`,
      false,
    ],
  ].forEach(([name, code, reported]) => {
    it(`checks ${name} with guards enabled`, () => {
      const ast = acorn.parse(code, { ecmaVersion: 2025, sourceType: "script" });
      assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, reported);
    });
  });

  [
    ["Uint8Array.fromBase64(x)", "Uint8ArrayFromBase64"],
    ["Uint8Array.fromHex(x)", "Uint8ArrayFromHex"],
    ["bytes.toBase64()", "Uint8ArrayToBase64"],
    ["bytes.toHex()", "Uint8ArrayToHex"],
    ["bytes.setFromBase64(x)", "Uint8ArraySetFromBase64"],
    ["bytes.setFromHex(x)", "Uint8ArraySetFromHex"],
  ].forEach(([usage, feature]) => {
    it(`checks the Uint8Array codec guard for ${feature} on the matching branch`, () => {
      const prefix = "const bytes=new Uint8Array(1);";
      assert.strictEqual(
        detectWithGuards(parse(`${prefix} if (${probe}) ${usage}`))[feature],
        false,
      );
      assert.strictEqual(
        detectWithGuards(parse(`${prefix} if (!(${probe})) ${usage}`))[feature],
        true,
      );
    });
  });

  it("keeps a script-global function finding for a destructured reference", () => {
    const source = `${declaration} const root=globalThis; if (${probe}) decode(text); const {decode: run}=root; run(text)`;
    const ast = acorn.parse(source, { ecmaVersion: 2025 });
    assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, true);
  });

  [
    'const {"decode": run}=globalThis; run()',
    'Reflect.get(globalThis,"decode")()',
    "const win=globalThis.window; win.decode()",
    "const root=globalThis.globalThis; root.decode()",
    'function run(decode){eval("globalThis.decode(text)")} run(null)',
  ].forEach((extra) => {
    it(`checks script-global access through ${extra}`, () => {
      const code = `${declaration} if (${probe}) decode(text); ${extra};`;
      const ast = acorn.parse(code, { ecmaVersion: 2025 });
      assert.strictEqual(detectWithGuards(ast).Uint8ArrayFromBase64, true);
    });
  });

  it("preserves an unknown receiver when collecting polyfill evidence", () => {
    const source =
      'function last(x){return x.findLast(f)} if(typeof Array.prototype.findLast === "function") last(xs)';
    const receivers = new Map();
    const result = detectFeaturesFromAST(parse(source), source, receivers, { checkGuards: true });
    assert.strictEqual(result.ArrayFindLast, true);
    assert.deepStrictEqual(Array.from(receivers.get("ArrayFindLast")), [null]);
  });

  it("preserves unrelated features behind a codec guard", () => {
    const result = detectWithGuards(parse(`if (${probe}) Math.sumPrecise(xs)`));
    assert.strictEqual(result.MathSumPrecise, true);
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

  it("should detect ArrayPrototypeAt for identifier .at() call with numeric arg", () => {
    const ast = parse("const arr = [1]; arr.at(0);");
    const result = detectFeaturesFromAST(ast);
    assert.strictEqual(result.ArrayPrototypeAt, true);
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
    const ast = parse("arr.at(-1);");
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
