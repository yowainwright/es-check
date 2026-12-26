const { ES_GLOBAL_MIN_VERSION } = require("./es");

const FUNCTION_SCOPE_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

const GLOBAL_BUILTIN_NAMES = new Set(Object.keys(ES_GLOBAL_MIN_VERSION));

const DECLARATION_ID_PARENT_TYPES = new Set([
  "ClassDeclaration",
  "ClassExpression",
  "FunctionDeclaration",
  "FunctionExpression",
  "VariableDeclarator",
]);

const IMPORT_LOCAL_PARENT_TYPES = new Set([
  "ImportDefaultSpecifier",
  "ImportNamespaceSpecifier",
  "ImportSpecifier",
]);

const PROPERTY_KEY_PARENT_TYPES = new Set([
  "MethodDefinition",
  "Property",
  "PropertyDefinition",
  "ImportAttribute",
]);

const LABEL_PARENT_TYPES = new Set(["BreakStatement", "ContinueStatement", "LabeledStatement"]);

const REGEXP_MODIFIER_PREFIXES = new Set(["i", "m", "s", "-"]);

const ITERATOR_FACTORIES = new Set(["values", "keys", "entries"]);
const STATIC_ITERATOR_FACTORIES = new Set([
  "Iterator.from",
  "Iterator.concat",
  "Iterator.zip",
  "Iterator.zipKeyed",
]);
const BYTE_FACTORIES = new Set(["Uint8Array.fromBase64", "Uint8Array.fromHex"]);
const DESCRIPTOR_FLAGS = new Set(["enumerable", "configurable", "writable"]);
const TYPED_ARRAY_BUILTINS = new Set([
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float16Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
]);
const ITERABLE_RECEIVER_TYPES = new Set(
  Array.from(TYPED_ARRAY_BUILTINS).concat("Array", "Map", "Set", "String"),
);
const CONSTRUCTOR_RECEIVERS = new Set(
  Array.from(ITERABLE_RECEIVER_TYPES).concat(
    "WeakMap",
    "DataView",
    "ArrayBuffer",
    "Promise",
    "Date",
  ),
);
const LOOP_SCOPE_TYPES = new Set(["ForStatement", "ForOfStatement", "ForInStatement"]);
const BLOCK_SCOPE_TYPES = new Set(["BlockStatement", "StaticBlock"]);

const JSON_PARSE_AST_INFO = { object: "JSON", property: "parse" };

const PROMISE_FACTORIES = new Set([
  "Array.fromAsync",
  "Promise.all",
  "Promise.allSettled",
  "Promise.any",
  "Promise.race",
  "Promise.reject",
  "Promise.resolve",
  "Promise.try",
]);

const STRING_FACTORIES = new Set([
  "RegExp.escape",
  "String.fromCharCode",
  "String.fromCodePoint",
  "String.raw",
]);

const CHILD_KEYS = [
  "body",
  "declarations",
  "expression",
  "left",
  "right",
  "argument",
  "callee",
  "arguments",
  "object",
  "property",
  "properties",
  "elements",
  "param",
  "params",
  "id",
  "init",
  "update",
  "test",
  "consequent",
  "alternate",
  "cases",
  "discriminant",
  "block",
  "handler",
  "finalizer",
  "source",
  "options",
  "attributes",
  "specifiers",
  "declaration",
  "exported",
  "imported",
  "local",
  "key",
  "value",
  "superClass",
  "expressions",
  "tag",
  "quasi",
];

module.exports = {
  FUNCTION_SCOPE_TYPES,
  BLOCK_SCOPE_TYPES,
  LOOP_SCOPE_TYPES,
  GLOBAL_BUILTIN_NAMES,
  DECLARATION_ID_PARENT_TYPES,
  IMPORT_LOCAL_PARENT_TYPES,
  PROPERTY_KEY_PARENT_TYPES,
  LABEL_PARENT_TYPES,
  REGEXP_MODIFIER_PREFIXES,
  BYTE_FACTORIES,
  ITERATOR_FACTORIES,
  STATIC_ITERATOR_FACTORIES,
  DESCRIPTOR_FLAGS,
  TYPED_ARRAY_BUILTINS,
  CONSTRUCTOR_RECEIVERS,
  ITERABLE_RECEIVER_TYPES,
  JSON_PARSE_AST_INFO,
  PROMISE_FACTORIES,
  STRING_FACTORIES,
  CHILD_KEYS,
};
