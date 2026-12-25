const { test } = require("node:test");
const assert = require("node:assert/strict");
const { FUNCTION_SCOPE_TYPES, FUNCTION_TYPES } = require("../../../lib/constants/ast");

test("the function inside a method introduces its scope", () => {
  assert.ok(FUNCTION_TYPES.has("MethodDefinition"));
  assert.ok(!FUNCTION_SCOPE_TYPES.has("MethodDefinition"));
  assert.ok(FUNCTION_SCOPE_TYPES.has("FunctionExpression"));
});
