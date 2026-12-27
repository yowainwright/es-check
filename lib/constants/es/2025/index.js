const ES16_FEATURES = {
  IteratorFrom: {
    minVersion: 16,
    example: "Iterator.from(values)",
    astInfo: {
      nodeType: "CallExpression",
      object: "Iterator",
      property: "from",
    },
  },
  IteratorMap: {
    minVersion: 16,
    example: "iterator.map(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "map",
    },
  },
  IteratorFilter: {
    minVersion: 16,
    example: "iterator.filter(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "filter",
    },
  },
  IteratorTake: {
    minVersion: 16,
    example: "iterator.take(2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "take",
    },
  },
  IteratorDrop: {
    minVersion: 16,
    example: "iterator.drop(2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "drop",
    },
  },
  IteratorFlatMap: {
    minVersion: 16,
    example: "iterator.flatMap(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "flatMap",
    },
  },
  IteratorReduce: {
    minVersion: 16,
    example: "iterator.reduce(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "reduce",
    },
  },
  IteratorToArray: {
    minVersion: 16,
    example: "iterator.toArray()",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "toArray",
    },
  },
  IteratorForEach: {
    minVersion: 16,
    example: "iterator.forEach(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "forEach",
    },
  },
  IteratorSome: {
    minVersion: 16,
    example: "iterator.some(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "some",
    },
  },
  IteratorEvery: {
    minVersion: 16,
    example: "iterator.every(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "every",
    },
  },
  IteratorFind: {
    minVersion: 16,
    example: "iterator.find(callback)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Iterator",
      property: "find",
    },
  },
  ImportAttributes: {
    minVersion: 16,
    example: 'import data from "./data.json" with { type: "json" }',
    astInfo: {
      nodeType: [
        "ImportDeclaration",
        "ExportNamedDeclaration",
        "ExportAllDeclaration",
        "ImportExpression",
      ],
      importAttributes: true,
    },
  },
  ImportOptions: {
    minVersion: 16,
    example: 'import("./data.json", options)',
    astInfo: {
      nodeType: "ImportExpression",
      importOptions: true,
    },
  },
  RegExpModifiers: {
    minVersion: 16,
    example: "/(?i:pattern)/",
    astInfo: {
      nodeType: "Literal",
      regexpModifiers: true,
    },
  },
  ArrayPrototypeGroup: {
    minVersion: 16,
    superseded: true,
    supersededBy: "ObjectGroupBy",
    example: "arr.group(x => x.category)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Array",
      property: "group",
      excludeObjects: ["console"],
    },
  },
  ArrayPrototypeGroupToMap: {
    minVersion: 16,
    superseded: true,
    supersededBy: "MapGroupBy",
    example: "arr.groupToMap(x => x.category)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Array",
      property: "groupToMap",
    },
  },
  PromiseTry: {
    minVersion: 16,
    example: "Promise.try(() => syncOrAsyncFunction())",
    astInfo: {
      nodeType: "CallExpression",
      object: "Promise",
      property: "try",
    },
  },
  IntlDurationFormat: {
    minVersion: 16,
    example: "new Intl.DurationFormat('en')",
    astInfo: {
      nodeType: "NewExpression",
      object: "Intl",
      property: "DurationFormat",
    },
  },
  DuplicateNamedCaptureGroups: {
    minVersion: 16,
    example: "/(?<name>a)|(?<name>b)/",
    astInfo: {
      nodeType: "Literal",
      duplicateNamedGroups: true,
    },
  },
  SetUnion: {
    minVersion: 16,
    example: "set1.union(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "union",
    },
  },
  SetIntersection: {
    minVersion: 16,
    example: "set1.intersection(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "intersection",
    },
  },
  SetDifference: {
    minVersion: 16,
    example: "set1.difference(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "difference",
    },
  },
  SetSymmetricDifference: {
    minVersion: 16,
    example: "set1.symmetricDifference(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "symmetricDifference",
    },
  },
  SetIsSubsetOf: {
    minVersion: 16,
    example: "set1.isSubsetOf(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "isSubsetOf",
    },
  },
  SetIsSupersetOf: {
    minVersion: 16,
    example: "set1.isSupersetOf(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "isSupersetOf",
    },
  },
  SetIsDisjointFrom: {
    minVersion: 16,
    example: "set1.isDisjointFrom(set2)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "Set",
      property: "isDisjointFrom",
    },
  },
  Float16Array: {
    minVersion: 16,
    example: "new Float16Array()",
    astInfo: {
      nodeType: "NewExpression",
      callee: "Float16Array",
    },
  },
  RegExpEscape: {
    minVersion: 16,
    example: "RegExp.escape(str)",
    astInfo: {
      nodeType: "CallExpression",
      object: "RegExp",
      property: "escape",
    },
  },
  MathF16Round: {
    minVersion: 16,
    example: "Math.f16round(value)",
    astInfo: {
      nodeType: "CallExpression",
      object: "Math",
      property: "f16round",
    },
  },
  DataViewGetFloat16: {
    minVersion: 16,
    example: "view.getFloat16(byteOffset)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "DataView",
      property: "getFloat16",
    },
  },
  DataViewSetFloat16: {
    minVersion: 16,
    example: "view.setFloat16(byteOffset, value)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "DataView",
      property: "setFloat16",
    },
  },
};

module.exports = { ES16_FEATURES };
