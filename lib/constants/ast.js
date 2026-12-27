const { ES_FEATURES, ES_GLOBAL_MIN_VERSION } = require("./es");

const NODE_TYPE_ALIASES = new Map([
  [
    "ExportDeclaration",
    ["ExportNamedDeclaration", "ExportDefaultDeclaration", "ExportAllDeclaration"],
  ],
  ["BigIntLiteral", ["Literal"]],
  ["NumericLiteralWithSeparator", ["Literal"]],
]);

const CALLABLE_NODE_TYPES = new Set(["CallExpression", "NewExpression"]);
const NAMED_DECLARATION_TYPES = new Set(["FunctionDeclaration", "ClassDeclaration"]);

const FUNCTION_SCOPE_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

const GLOBAL_BUILTIN_NAMES = new Set(Object.keys(ES_GLOBAL_MIN_VERSION));

const DECLARATION_ID_PARENT_TYPES = new Set(
  Array.from(NAMED_DECLARATION_TYPES).concat(
    "ClassExpression",
    "FunctionExpression",
    "VariableDeclarator",
  ),
);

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
const REGEXP_LOOKBEHIND_PREFIXES = new Set(["=", "!"]);

const OBJECT_DEFINE_PROPERTY = "Object.defineProperty";
const DESCRIPTOR_FLAGS = new Set(["enumerable", "configurable", "writable"]);

const exportObject = "exports";
const moduleMarker = "__esModule";
const COMMONJS = {
  exportObject,
  moduleMarker,
  exportPrefix: `${exportObject}.`,
  markerPath: `${exportObject}.${moduleMarker}`,
};

const MAP_CONSTRUCTORS = ["Map", "WeakMap"];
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
const ARRAY_CONSTRUCTORS = new Set(Array.from(TYPED_ARRAY_BUILTINS).concat("Array"));
const ITERABLE_RECEIVER_TYPES = new Set(
  Array.from(ARRAY_CONSTRUCTORS).concat("Map", "Set", "String"),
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

const JSON_PARSE_AST_INFO = ES_FEATURES.JSONParseSource.astInfo;

const ARRAY_FACTORIES = new Set(["from", "of"]);
const ITERATOR_FACTORIES = new Set(["values", "keys", "entries"]);
const FACTORY_RECEIVERS = new Map([
  ["Array", "Array"],
  ["Array.fromAsync", "Promise"],
  ["Iterator.concat", "Iterator"],
  ["Iterator.from", "Iterator"],
  ["Iterator.zip", "Iterator"],
  ["Iterator.zipKeyed", "Iterator"],
  ["Promise.all", "Promise"],
  ["Promise.allSettled", "Promise"],
  ["Promise.any", "Promise"],
  ["Promise.race", "Promise"],
  ["Promise.reject", "Promise"],
  ["Promise.resolve", "Promise"],
  ["Promise.try", "Promise"],
  ["RegExp.escape", "String"],
  ["String", "String"],
  ["String.fromCharCode", "String"],
  ["String.fromCodePoint", "String"],
  ["String.raw", "String"],
  ["Uint8Array.fromBase64", "Uint8Array"],
  ["Uint8Array.fromHex", "Uint8Array"],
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
  NODE_TYPE_ALIASES,
  CALLABLE_NODE_TYPES,
  NAMED_DECLARATION_TYPES,
  FUNCTION_SCOPE_TYPES,
  BLOCK_SCOPE_TYPES,
  LOOP_SCOPE_TYPES,
  GLOBAL_BUILTIN_NAMES,
  DECLARATION_ID_PARENT_TYPES,
  IMPORT_LOCAL_PARENT_TYPES,
  PROPERTY_KEY_PARENT_TYPES,
  LABEL_PARENT_TYPES,
  REGEXP_MODIFIER_PREFIXES,
  REGEXP_LOOKBEHIND_PREFIXES,
  OBJECT_DEFINE_PROPERTY,
  DESCRIPTOR_FLAGS,
  COMMONJS,
  MAP_CONSTRUCTORS,
  TYPED_ARRAY_BUILTINS,
  ARRAY_CONSTRUCTORS,
  CONSTRUCTOR_RECEIVERS,
  ITERABLE_RECEIVER_TYPES,
  JSON_PARSE_AST_INFO,
  ARRAY_FACTORIES,
  ITERATOR_FACTORIES,
  FACTORY_RECEIVERS,
  CHILD_KEYS,
};
