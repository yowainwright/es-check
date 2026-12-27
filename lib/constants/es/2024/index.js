const ES15_FEATURES = {
  StringIsWellFormed: {
    minVersion: 15,
    example: "str.isWellFormed()",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "String",
      property: "isWellFormed",
    },
  },
  StringToWellFormed: {
    minVersion: 15,
    example: "str.toWellFormed()",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "String",
      property: "toWellFormed",
    },
  },
  RegExpUnicodeSetFlag: {
    minVersion: 15,
    example: "/pattern/v",
    astInfo: {
      nodeType: "Literal",
      flags: "v",
    },
  },
  PromiseWithResolvers: {
    minVersion: 15,
    example: "Promise.withResolvers()",
    astInfo: {
      nodeType: "CallExpression",
      object: "Promise",
      property: "withResolvers",
    },
  },
  ObjectGroupBy: {
    minVersion: 15,
    example: "Object.groupBy(array, fn)",
    astInfo: {
      nodeType: "CallExpression",
      object: "Object",
      property: "groupBy",
    },
  },
  MapGroupBy: {
    minVersion: 15,
    example: "Map.groupBy(array, fn)",
    astInfo: {
      nodeType: "CallExpression",
      object: "Map",
      property: "groupBy",
    },
  },
  AtomicsWaitAsync: {
    minVersion: 15,
    example: "Atomics.waitAsync(typedArray, index, value)",
    astInfo: {
      nodeType: "CallExpression",
      object: "Atomics",
      property: "waitAsync",
    },
  },
  ArrayBufferTransfer: {
    minVersion: 15,
    example: "buffer.transfer(newByteLength)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "ArrayBuffer",
      property: "transfer",
    },
  },
  ArrayBufferTransferToFixedLength: {
    minVersion: 15,
    example: "buffer.transferToFixedLength(newByteLength)",
    astInfo: {
      nodeType: "CallExpression",
      receiver: "ArrayBuffer",
      property: "transferToFixedLength",
    },
  },
};

module.exports = { ES15_FEATURES };
