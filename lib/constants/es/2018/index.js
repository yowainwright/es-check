const ES9_FEATURES = {
  ObjectRest: {
    minVersion: 9,
    example: "const { ...rest } = obj;",
    astInfo: {
      nodeType: "ObjectPattern",
      childType: "RestElement",
    },
  },
  ObjectSpread: {
    minVersion: 9,
    example: "const obj2 = { ...obj};",
    astInfo: {
      nodeType: "ObjectExpression",
      childType: "SpreadElement",
    },
  },
  AsyncIteration: {
    minVersion: 9,
    example: "for await (const x of asyncIterable) {}",
    astInfo: {
      nodeType: ["ForOfStatement", "FunctionDeclaration", "FunctionExpression"],
      asyncIteration: true,
    },
  },
  RegExpDotAllFlag: {
    minVersion: 9,
    example: "/./s",
    astInfo: {
      nodeType: "Literal",
      flags: "s",
    },
  },
  RegExpNamedCaptureGroups: {
    minVersion: 9,
    example: "/(?<name>a)/",
    astInfo: {
      nodeType: "Literal",
      namedCaptureGroups: true,
    },
  },
  PromiseFinally: {
    minVersion: 9,
    example: "promise.finally(() => {})",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Promise",
      property: "finally",
    },
  },
};

module.exports = { ES9_FEATURES };
