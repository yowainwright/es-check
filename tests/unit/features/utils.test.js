const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../../helpers");
const { ES13_FEATURES } = require("../../../lib/constants/es/2022");
const {
  checkMap,
  normalizeNodeType,
  buildFeatureIndex,
  matchesFeature,
} = require("../../../lib/features/utils");

describe("normalizeNodeType()", () => {
  it("should expand ExportDeclaration to all export types", () => {
    const result = normalizeNodeType("ExportDeclaration");
    assert.deepStrictEqual(result, [
      "ExportNamedDeclaration",
      "ExportDefaultDeclaration",
      "ExportAllDeclaration",
    ]);
  });

  it("should expand BigIntLiteral to Literal", () => {
    const result = normalizeNodeType("BigIntLiteral");
    assert.deepStrictEqual(result, ["Literal"]);
  });

  it("should return single-element array for regular types", () => {
    const result = normalizeNodeType("CallExpression");
    assert.deepStrictEqual(result, ["CallExpression"]);
  });
});

describe("buildFeatureIndex()", () => {
  it("indexes a feature across multiple node types", () => {
    const nodeTypes = ["ImportDeclaration", "ImportExpression"];
    const index = buildFeatureIndex({ Test: { astInfo: { nodeType: nodeTypes } } });
    assert.strictEqual(index.ImportDeclaration[0].name, "Test");
    assert.strictEqual(index.ImportExpression[0].name, "Test");
  });

  it("should index features by node type", () => {
    const features = {
      TestFeature: {
        astInfo: { nodeType: "CallExpression", property: "test" },
      },
    };
    const index = buildFeatureIndex(features);
    assert.strictEqual(index.CallExpression.length, 1);
    assert.strictEqual(index.CallExpression[0].name, "TestFeature");
  });

  it("should skip features without astInfo", () => {
    const features = {
      NoAstInfo: { minVersion: 6 },
    };
    const index = buildFeatureIndex(features);
    assert.deepStrictEqual(index, {});
  });

  it("should expand ExportDeclaration to multiple keys", () => {
    const features = {
      Export: {
        astInfo: { nodeType: "ExportDeclaration" },
      },
    };
    const index = buildFeatureIndex(features);
    assert.ok(index.ExportNamedDeclaration);
    assert.ok(index.ExportDefaultDeclaration);
    assert.ok(index.ExportAllDeclaration);
  });
});

describe("matchesFeature()", () => {
  it("should match childType in array elements", () => {
    const node = {
      type: "ArrayExpression",
      elements: [{ type: "SpreadElement" }],
    };
    const astInfo = {
      nodeType: "ArrayExpression",
      childType: "SpreadElement",
    };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should not match when childType is missing", () => {
    const node = {
      type: "ArrayExpression",
      elements: [{ type: "Literal" }],
    };
    const astInfo = {
      nodeType: "ArrayExpression",
      childType: "SpreadElement",
    };
    assert.strictEqual(matchesFeature(node, astInfo), false);
  });

  it("should match Identifier by name", () => {
    const node = { type: "Identifier", name: "globalThis" };
    const astInfo = { nodeType: "Identifier", name: "globalThis" };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should match BigIntLiteral", () => {
    const node = { type: "Literal", bigint: "123" };
    const astInfo = { nodeType: "BigIntLiteral" };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should match VariableDeclaration kind", () => {
    const node = { type: "VariableDeclaration", kind: "const" };
    const astInfo = { nodeType: "VariableDeclaration", kind: "const" };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should not match wrong kind", () => {
    const node = { type: "VariableDeclaration", kind: "let" };
    const astInfo = { nodeType: "VariableDeclaration", kind: "const" };
    assert.strictEqual(matchesFeature(node, astInfo), false);
  });

  it("should match operator", () => {
    const node = { type: "BinaryExpression", operator: "**" };
    const astInfo = { nodeType: "BinaryExpression", operator: "**" };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should match operators array", () => {
    const node = { type: "AssignmentExpression", operator: "&&=" };
    const astInfo = {
      nodeType: "AssignmentExpression",
      operators: ["&&=", "||=", "??="],
    };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should not match when operator not in operators array", () => {
    const node = { type: "AssignmentExpression", operator: "=" };
    const astInfo = {
      nodeType: "AssignmentExpression",
      operators: ["&&=", "||=", "??="],
    };
    assert.strictEqual(matchesFeature(node, astInfo), false);
  });

  it("should match superClass presence", () => {
    const node = {
      type: "ClassDeclaration",
      superClass: { type: "Identifier" },
    };
    const astInfo = { nodeType: "ClassDeclaration", property: "superClass" };
    assert.strictEqual(matchesFeature(node, astInfo), true);
  });

  it("should not match when superClass is null", () => {
    const node = { type: "ClassDeclaration", superClass: null };
    const astInfo = { nodeType: "ClassDeclaration", property: "superClass" };
    assert.strictEqual(matchesFeature(node, astInfo), false);
  });
});

describe("checkMap()", () => {
  it("should check kind constraint", () => {
    const node = { kind: "const" };
    const astInfo = { kind: "const" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should fail when kind does not match", () => {
    const node = { kind: "let" };
    const astInfo = { kind: "const" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should check operator constraint", () => {
    const node = { operator: "===" };
    const astInfo = { operator: "===" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should fail when operator does not match", () => {
    const node = { operator: "==" };
    const astInfo = { operator: "===" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should check callee constraint", () => {
    const node = { callee: { name: "require" } };
    const astInfo = { callee: "require" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should fail when callee does not match", () => {
    const node = { callee: { name: "import" } };
    const astInfo = { callee: "require" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should check object constraint", () => {
    const node = {
      callee: {
        object: { name: "Array" },
      },
    };
    const astInfo = { object: "Array" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should check object and property constraints", () => {
    const node = {
      callee: {
        object: { name: "Array" },
        property: { name: "from" },
      },
    };
    const astInfo = { object: "Array", property: "from" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should fail when property does not match", () => {
    const node = {
      callee: {
        object: { name: "Array" },
        property: { name: "map" },
      },
    };
    const astInfo = { object: "Array", property: "from" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should handle Identifier type callee with object constraint", () => {
    const node = {
      callee: {
        type: "Identifier",
        name: "Array",
      },
    };
    const astInfo = { object: "Array" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should check property without object", () => {
    const node = {
      callee: {
        property: { name: "includes" },
      },
    };
    const astInfo = { property: "includes" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should exclude objects when specified", () => {
    const node = {
      callee: {
        object: { name: "String" },
        property: { name: "includes" },
      },
    };
    const astInfo = {
      property: "includes",
      excludeObjects: ["String"],
    };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should pass when object is not in exclude list", () => {
    const node = {
      callee: {
        object: { name: "Array" },
        property: { name: "includes" },
      },
    };
    const astInfo = {
      property: "includes",
      excludeObjects: ["String"],
    };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should handle multiple constraints", () => {
    const node = {
      kind: "const",
      operator: "===",
      callee: { name: "require" },
    };
    const astInfo = {
      kind: "const",
      operator: "===",
      callee: "require",
    };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  [
    ["[1].at(-1)", true],
    ["arr.at(-1)", false],
    ["arguments.at(0)", false],
    ["items.at(0)", false],
    ["ids.at(0)", false],
    ["Array(3).at(-1)", true],
    ["Array.from(items).at(-1)", true],
    ["[1].map(fn).at(-1)", true],
    ["custom.map(fn).at(-1)", false],
    ["foo.at(-1)", false],
    ["store.lookup().at(-1)", false],
    ["factory()().at(-1)", false],
  ].forEach(([code, expected]) => {
    it(`classifies ${code} as ${expected ? "an array" : "a custom"} call`, () => {
      const node = parse(code, "script").body[0].expression;
      assert.strictEqual(checkMap(node, ES13_FEATURES.ArrayPrototypeAt.astInfo), expected);
    });
  });

  // ── Set-like call detection ──

  it("should detect new Set().union() as Set method", () => {
    const node = {
      callee: {
        object: {
          type: "NewExpression",
          callee: { name: "Set" },
        },
        property: { name: "union" },
      },
    };
    const astInfo = { property: "union", requireSetLikeCall: true };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should detect set-like variable names as Set method", () => {
    const node = {
      callee: {
        object: { type: "Identifier", name: "set1" },
        property: { name: "union" },
      },
    };
    const astInfo = { property: "union", requireSetLikeCall: true };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should reject non-Set .union() calls (e.g. Zod z.union())", () => {
    const node = {
      callee: {
        object: { type: "Identifier", name: "z" },
        property: { name: "union" },
      },
    };
    const astInfo = { property: "union", requireSetLikeCall: true };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should reject non-Set .intersection() calls", () => {
    const node = {
      callee: {
        object: { type: "Identifier", name: "schema" },
        property: { name: "intersection" },
      },
    };
    const astInfo = { property: "intersection", requireSetLikeCall: true };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  it("should detect set-prefixed/suffixed variable names", () => {
    const setNames = ["mySet", "firstSet", "resultSet", "setCache", "set3"];
    const astInfo = { property: "union", requireSetLikeCall: true };

    for (const name of setNames) {
      const node = {
        callee: {
          object: { type: "Identifier", name },
          property: { name: "union" },
        },
      };
      const result = checkMap(node, astInfo);
      assert.strictEqual(result, true, `Expected true for "${name}.union()"`);
    }
  });

  it("should reject non-Set names that happen to contain set", () => {
    const nonSetNames = ["settings", "setup", "setter", "offset", "dataset", "reset", "asset"];
    const astInfo = { property: "union", requireSetLikeCall: true };

    for (const name of nonSetNames) {
      const node = {
        callee: {
          object: { type: "Identifier", name },
          property: { name: "union" },
        },
      };
      const result = checkMap(node, astInfo);
      assert.strictEqual(result, false, `Expected false for "${name}.union()"`);
    }
  });

  it("should reject generic non-Set object names for Set methods", () => {
    const nonSetNames = ["z", "schema", "builder", "query", "ctx"];
    const astInfo = { property: "union", requireSetLikeCall: true };

    for (const name of nonSetNames) {
      const node = {
        callee: {
          object: { type: "Identifier", name },
          property: { name: "union" },
        },
      };
      const result = checkMap(node, astInfo);
      assert.strictEqual(result, false, `Expected false for "${name}.union()"`);
    }
  });

  it("should reject .union() without callee object", () => {
    const node = {
      callee: {
        property: { name: "union" },
      },
    };
    const astInfo = { property: "union", requireSetLikeCall: true };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });

  // ── PromiseAny with object constraint ──

  it("should detect Promise.any() with object constraint", () => {
    const node = {
      callee: {
        object: { name: "Promise" },
        property: { name: "any" },
      },
    };
    const astInfo = { object: "Promise", property: "any" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, true);
  });

  it("should reject non-Promise .any() calls with object constraint", () => {
    const node = {
      callee: {
        object: { name: "z" },
        property: { name: "any" },
      },
    };
    const astInfo = { object: "Promise", property: "any" };

    const result = checkMap(node, astInfo);
    assert.strictEqual(result, false);
  });
});
