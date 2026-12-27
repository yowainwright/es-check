const { tokenizer } = require("acorn");
const { LATEST_PARSER_VERSION, MAP_CONSTRUCTORS } = require("../constants");
const {
  BYTE_FACTORIES,
  TYPED_ARRAY_BUILTINS,
  FUNCTION_SCOPE_TYPES,
  GLOBAL_BUILTIN_NAMES,
  REGEXP_MODIFIER_PREFIXES,
  ITERATOR_FACTORIES,
  STATIC_ITERATOR_FACTORIES,
  CONSTRUCTOR_RECEIVERS,
  ITERABLE_RECEIVER_TYPES,
  JSON_PARSE_AST_INFO,
  PROMISE_FACTORIES,
  STRING_FACTORIES,
} = require("../constants/ast");
const {
  isIdentifierReference,
  getGlobalReferenceName,
  getMemberPath,
  isDeclared,
  getPropertyName,
  getStaticPropertyName,
  getParameterBinding,
  isStringLiteral,
  visitArray,
} = require("../detector/utils");

function buildFeatureIndex(features) {
  return Object.entries(features).reduce((index, [name, { astInfo }]) => {
    const hasNodeType = Boolean(astInfo?.nodeType);
    if (!hasNodeType) return index;
    return addFeatureIndexEntries(index, name, astInfo);
  }, {});
}

function matchesFeature(node, astInfo, context = {}) {
  if (astInfo.jsonParseSource) return hasJSONParseSource(node, context);
  if (astInfo.importAttributes) return hasImportAttributes(node, context.sourceCode);
  if (astInfo.importOptions) return hasImportOptions(node, context.sourceCode);
  if (astInfo.name) return isNamedIdentifierMatch(node, astInfo, context);
  const isStaticMember = node.type === "MemberExpression" && astInfo.object;
  if (isStaticMember) return matchesStaticMember(node, astInfo, context);
  return matchesNode(node, astInfo, context);
}

function normalizeNodeType(nodeType) {
  if (Array.isArray(nodeType)) return nodeType;
  if (nodeType === "ExportDeclaration") {
    return ["ExportNamedDeclaration", "ExportDefaultDeclaration", "ExportAllDeclaration"];
  }
  const isNumericLiteral =
    nodeType === "BigIntLiteral" || nodeType === "NumericLiteralWithSeparator";
  if (isNumericLiteral) return ["Literal"];
  return [nodeType];
}

function isNativeJSONParseCall(node, context) {
  if (node.type !== "CallExpression") return false;
  if (!checkMap(node, JSON_PARSE_AST_INFO)) return false;
  return !isShadowedGlobalReference(node, JSON_PARSE_AST_INFO, context);
}

function checkMap(node, astInfo, context = {}) {
  if (hasSyntaxMismatch(node, astInfo)) return false;
  const { callee } = node;
  if (!matchesCallee(callee, astInfo)) return false;
  return matchesArguments(node, astInfo, context);
}

function getBuiltinReceiver(node, { scope }) {
  const receiver = getReceiverExpression(node, scope?.initializers);
  if (!receiver) return null;
  const builtin = getDirectBuiltin(receiver, scope);
  if (builtin) return builtin;
  if (receiver.type !== "CallExpression") return null;
  const initializers = node.type === "Identifier" ? undefined : scope?.initializers;
  return getIteratorFactory(receiver.callee, scope, initializers);
}

function matchesNode(node, astInfo, context) {
  if (astInfo.childType) {
    const children = node.elements || node.properties || [];
    return children.some((child) => child?.type === astInfo.childType);
  }
  if (astInfo.await) return node.await === true;
  if (isCallableNode(node)) return isCallableFeatureMatch(node, astInfo, context);
  if (hasSyntaxMismatch(node, astInfo)) return false;
  return matchesExpression(node, astInfo, context);
}

function matchesExpression(node, astInfo, context) {
  if (astInfo.topLevel) return isTopLevelAwaitMatch(node, context);
  if (astInfo.leftIsPrivate) return isPrivateBrandCheckMatch(node);
  if (astInfo.noParam) return isOptionalCatchBindingMatch(node);
  if (astInfo.property === "superClass") return node.superClass !== null;
  if (astInfo.regexpModifiers) return hasRegExpModifiers(node);
  if (astInfo.duplicateNamedGroups) return hasDuplicateNamedGroups(node);
  return matchesLiteral(node, astInfo);
}

function matchesLiteral(node, astInfo) {
  if (astInfo.flags) return node.regex?.flags.includes(astInfo.flags) === true;
  if (astInfo.nodeType === "BigIntLiteral") return node.bigint !== undefined;
  if (astInfo.nodeType !== "NumericLiteralWithSeparator") return true;
  const isNumeric = typeof node.value === "number" || node.bigint !== undefined;
  if (!isNumeric) return false;
  return node.raw?.includes("_") === true;
}

function matchesCallee(callee, astInfo) {
  const wrongCallee = astInfo.callee && callee?.name !== astInfo.callee;
  if (wrongCallee) return false;
  const object = callee?.object;
  if (!astInfo.property) return matchesCalleeObject(callee, astInfo.object);
  const name = getStaticPropertyName(callee);
  if (name !== astInfo.property) return false;
  return matchesReceiverName(object?.name, astInfo);
}

function matchesReceiverName(receiver, astInfo) {
  if (astInfo.object) return receiver === astInfo.object;
  return !astInfo.excludeObjects?.includes(receiver);
}

function matchesCalleeObject(callee, name) {
  if (!name) return true;
  const receiver = callee?.object?.name;
  if (receiver === name) return true;
  const isIdentifier = callee?.type === "Identifier";
  if (!isIdentifier) return false;
  return callee.name === name;
}

function matchesArguments(node, astInfo, context) {
  const missingCause = astInfo.hasOptionsCause && !hasOptionsCause(node);
  if (missingCause) return false;
  if (!astInfo.receiver) return true;
  const builtin = getBuiltinReceiver(node.callee?.object, context);
  const typedArray = astInfo.receiver === "Array" && TYPED_ARRAY_BUILTINS.has(builtin);
  if (typedArray) return true;
  if (astInfo.receiver === "Map") return MAP_CONSTRUCTORS.has(builtin);
  return builtin === astInfo.receiver;
}

function addFeatureIndexEntries(index, name, astInfo) {
  const entry = { name, astInfo };
  const types = normalizeNodeType(astInfo.nodeType);

  visitArray(types, (type) => {
    const existing = index[type] || [];
    index[type] = existing.concat(entry);
  });

  return index;
}

function matchesStaticMember(node, astInfo, context) {
  if (context.parent?.operator === "typeof") return false;
  const path = getMemberPath(node, context.scope);
  return path === `${astInfo.object}.${astInfo.property}`;
}

function isNamedIdentifierMatch(node, astInfo, context) {
  if (context.parent?.operator === "typeof") return false;
  if (node.type !== "Identifier") return false;
  if (node.name !== astInfo.name) return false;
  if (!isIdentifierReference(node, context.parent)) return false;
  return !isShadowedGlobalReference(node, astInfo, context);
}

function hasSyntaxMismatch(node, astInfo) {
  const wrongKind = astInfo.kind && node.kind !== astInfo.kind;
  if (wrongKind) return true;
  const wrongOperator = astInfo.operator && node.operator !== astInfo.operator;
  if (wrongOperator) return true;
  if (!astInfo.operators) return false;
  return !astInfo.operators.includes(node.operator);
}

function isTopLevelAwaitMatch(node, context) {
  if (!context.isTopLevel) return false;
  const isAwait = node.type === "AwaitExpression" || node.await === true;
  return isAwait;
}

function isPrivateBrandCheckMatch(node) {
  if (node.type !== "BinaryExpression") return false;
  return node.left?.type === "PrivateIdentifier";
}

function isOptionalCatchBindingMatch(node) {
  if (node.type !== "CatchClause") return false;
  return node.param == null;
}

function isCallableNode(node) {
  const isCallExpression = node.type === "CallExpression";
  const isNewExpression = node.type === "NewExpression";
  return isCallExpression || isNewExpression;
}

function isCallableFeatureMatch(node, astInfo, context) {
  if (!checkMap(node, astInfo, context)) return false;
  return !isShadowedGlobalReference(node, astInfo, context);
}

function hasJSONParseSource(node, context) {
  if (node.type === "CallExpression") return hasSourceReviver(node, context);
  const source = getSourceObject(node, context.parent);
  if (source?.type !== "Identifier") return false;
  let scope = context.scope;
  while (scope) {
    if (scope.isFunction) return scope.reviver === source.name;
    if (scope.names.has(source.name)) return false;
    scope = scope.parent;
  }
  return false;
}

function getSourceObject(node, parent) {
  if (node.type === "MemberExpression") {
    const source = getStaticPropertyName(node) === "source";
    return source ? node.object : null;
  }
  if (!isSourceDestructuring(node)) return null;
  return parent?.init || parent?.right;
}

function getIteratorFactory(callee, scope, initializers) {
  if (callee.type !== "MemberExpression") return null;
  const receiver = getReceiverExpression(callee.object, initializers);
  if (!receiver) return null;
  const method = getStaticPropertyName(callee);
  const builtin = getDirectBuiltin(receiver, scope);
  if (!ITERABLE_RECEIVER_TYPES.has(builtin)) return null;
  const matchAll = method === "matchAll";
  const factory = builtin === "String" ? matchAll : ITERATOR_FACTORIES.has(method);
  if (factory) return "Iterator";
  const symbol = callee.computed && getMemberPath(callee.property, scope) === "Symbol.iterator";
  return symbol ? "Iterator" : null;
}

function getReceiverExpression(node, initializers) {
  const isName = node?.type === "Identifier";
  const receiver = isName ? initializers?.get(node.name) : node;
  if (receiver?.type === "ChainExpression") return receiver.expression;
  return receiver;
}

function getDirectBuiltin(node, scope) {
  if (node.type === "ArrayExpression") return "Array";
  const string = isStringLiteral(node) || node.type === "TemplateLiteral";
  if (string) return "String";
  if (node.type === "ImportExpression") return "Promise";
  if (node.type === "NewExpression") return getConstructorName(node.callee, scope);
  if (node.type === "CallExpression") return getFactoryBuiltin(node.callee, scope);
  return getBuiltinMember(node, scope);
}

function getBuiltinMember(node, scope) {
  if (node.type === "TaggedTemplateExpression") {
    const raw = getMemberPath(node.tag, scope) === "String.raw";
    return raw ? "String" : null;
  }
  if (node.type !== "MemberExpression") return null;
  if (getStaticPropertyName(node) !== "prototype") return null;
  return getConstructorName(node.object, scope);
}

function getFactoryBuiltin(callee, scope) {
  const name = getMemberPath(callee, scope);
  const constructor = name === "Array" || name === "String";
  if (constructor) return name;
  if (PROMISE_FACTORIES.has(name)) return "Promise";
  if (STRING_FACTORIES.has(name)) return "String";
  if (STATIC_ITERATOR_FACTORIES.has(name)) return "Iterator";
  if (BYTE_FACTORIES.has(name)) return "Uint8Array";
  return getArrayFactory(callee, scope);
}

function getArrayFactory(callee, scope) {
  const method = getStaticPropertyName(callee);
  const factory = method === "from" || method === "of";
  if (!factory) return null;
  const name = getConstructorName(callee.object, scope);
  const array = name === "Array" || TYPED_ARRAY_BUILTINS.has(name);
  return array ? name : null;
}

function getConstructorName(callee, scope) {
  if (callee?.type === "MemberExpression") {
    if (getMemberPath(callee.object, scope) !== "globalThis") return null;
    const property = getStaticPropertyName(callee);
    return CONSTRUCTOR_RECEIVERS.has(property) ? property : null;
  }
  const name = callee?.name;
  if (!CONSTRUCTOR_RECEIVERS.has(name)) return null;
  return isDeclared(scope, name) ? null : name;
}

function hasSourceReviver(node, context) {
  if (!isNativeJSONParseCall(node, context)) return false;
  const reviver = node.arguments[1];
  if (!FUNCTION_SCOPE_TYPES.has(reviver?.type)) return false;
  return isSourceDestructuring(reviver.params[2]);
}

function isSourceDestructuring(parameter) {
  const pattern = getParameterBinding(parameter);
  if (pattern?.type !== "ObjectPattern") return false;
  return pattern.properties.some((property) => {
    const name = getPropertyName(property);
    return name === "source";
  });
}

function isShadowedGlobalReference(node, astInfo, context) {
  const name = getGlobalReferenceName(node, astInfo);
  if (!GLOBAL_BUILTIN_NAMES.has(name)) return false;
  return isDeclared(context.scope, name);
}

function hasImportAttributes(node, sourceCode) {
  if (node.type === "ImportExpression") {
    const properties = node.options?.properties || [];
    return properties.some((property) => {
      const name = getPropertyName(property);
      return name === "with";
    });
  }
  if (node.attributes?.length > 0) return true;
  if (!node.source) return false;
  const token = getImportSuffixToken(node, sourceCode);
  return token?.value === "with";
}

function hasImportOptions(node, sourceCode) {
  if (node.options) return true;
  const token = getImportSuffixToken(node, sourceCode);
  return token?.type.label === ",";
}

function getImportSuffixToken(node, sourceCode) {
  if (sourceCode === undefined) return null;
  const suffix = sourceCode.slice(node.source.end, node.end);
  const tokens = tokenizer(suffix, { ecmaVersion: LATEST_PARSER_VERSION });
  let token = tokens.getToken();
  while (token.type.label === ")") token = tokens.getToken();
  return token;
}

function hasRegExpModifiers(node) {
  if (!node.regex) return false;
  const isModifier = (pattern, start) => REGEXP_MODIFIER_PREFIXES.has(pattern[start]);
  return someRegExpGroup(node.regex, isModifier);
}

function hasDuplicateNamedGroups(node) {
  const hasNames = node.regex?.pattern.includes("(?<");
  if (!hasNames) return false;
  const names = new Set();
  return someRegExpGroup(node.regex, (pattern, start) => {
    const isLookbehind = pattern[start + 1] === "=" || pattern[start + 1] === "!";
    const isCapture = pattern[start] === "<" && !isLookbehind;
    if (!isCapture) return false;
    const raw = pattern.slice(start + 1, pattern.indexOf(">", start));
    const name = decodeGroupName(raw);
    if (names.has(name)) return true;
    names.add(name);
    return false;
  });
}

function decodeGroupName(raw) {
  const hasEscape = raw.includes("\\");
  if (!hasEscape) return raw;
  const tokens = tokenizer(`"${raw}"`, { ecmaVersion: LATEST_PARSER_VERSION });
  return tokens.getToken().value;
}

function someRegExpGroup({ pattern, flags }, matches) {
  const nestedClasses = flags.includes("v");
  let depth = 0;
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "\\") {
      index += 1;
      continue;
    }
    depth = getCharacterClassDepth(character, depth, nestedClasses);
    const startsGroup = depth === 0 && pattern.startsWith("(?", index);
    const found = startsGroup && matches(pattern, index + 2);
    if (found) return true;
  }
  return false;
}

function getCharacterClassDepth(character, depth, nestedClasses) {
  const canOpen = depth === 0 || nestedClasses;
  const opens = character === "[" && canOpen;
  const closes = character === "]" && depth > 0;
  if (opens) return depth + 1;
  if (closes) return depth - 1;
  return depth;
}

function hasOptionsCause(node) {
  const options = node.arguments?.[1];
  if (options?.type !== "ObjectExpression") return false;
  return options.properties?.some(isCauseProperty);
}

function isCauseProperty(prop) {
  if (prop.type !== "Property") return false;
  if (prop.key?.type !== "Identifier") return false;
  return prop.key.name === "cause";
}

module.exports = {
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  isNativeJSONParseCall,
  checkMap,
  getBuiltinReceiver,
};
