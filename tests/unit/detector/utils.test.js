const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("acorn");
const {
  createProgramScope,
  createFunctionScope,
  createBlockScope,
  getGlobalReferenceName,
  getMemberPath,
  isDeclared,
  isIdentifierReference,
  visitChildNodes,
} = require("../../../lib/detector/utils");

const options = { ecmaVersion: 2025 };

test("a prototype call refers to the global only when it is the root object", () => {
  const { body } = parse("Array.prototype.at(); local.Array.at();", options);
  const info = { object: "Array" };
  assert.equal(getGlobalReferenceName(body[0].expression, info), "Array");
  assert.equal(getGlobalReferenceName(body[1].expression, info), null);
});

test("var is visible outside a block while let stays inside it", () => {
  const ast = parse("{ var outer; let inner; }", options);
  const program = createProgramScope(ast);
  const block = createBlockScope(ast.body[0], program);

  assert.equal(isDeclared(program, "outer"), true);
  assert.equal(isDeclared(program, "inner"), false);
  assert.equal(isDeclared(block, "inner"), true);
});

test("a destructured parameter shadows the global only inside the function", () => {
  const ast = parse("function f({ local: Promise }) { Promise.resolve(); }", options);
  const [fn] = ast.body;
  const { callee } = fn.body.body[0].expression;
  const program = createProgramScope(ast);
  const scope = createFunctionScope(fn, program);

  assert.equal(isDeclared(scope, "local"), false);
  assert.equal(getMemberPath(callee, scope), null);
  assert.equal(getMemberPath(callee, program), "Promise.resolve");
});

test("static keys distinguish a dotted property name from a nested path", () => {
  const { body } = parse('a["b.c"]; a.b.c; a[key];', options);
  const [dotted, nested, dynamic] = body.map((statement) => statement.expression);

  assert.equal(getMemberPath(nested), "a.b.c");
  assert.equal(getMemberPath(dynamic), null);
  assert.equal(getMemberPath(dotted), null);
});

test("only computed member names count as identifier references", () => {
  const { body } = parse("obj.key; obj[key];", options);
  const references = new Set();
  for (const { expression } of body) {
    visitChildNodes(expression, (child) => {
      if (isIdentifierReference(child, expression)) references.add(child);
    });
  }

  assert.equal(references.has(body[0].expression.object), true);
  assert.equal(references.has(body[0].expression.property), false);
  assert.equal(references.has(body[1].expression.property), true);
});
