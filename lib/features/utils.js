const { tokenizer } = require("acorn");
const {
  POLYFILL_RECEIVER_BUILTINS,
  FEATURE_BUILTIN,
  LATEST_PARSER_VERSION,
  COMMON_NON_SET_NAMES,
} = require("../constants");
const {
  FUNCTION_SCOPE_TYPES,
  GLOBAL_BUILTIN_NAMES,
  REGEXP_MODIFIER_PREFIXES,
  ITERATOR_RETURNING_HELPERS,
  ITERATOR_FACTORIES,
  STATIC_ITERATOR_FACTORIES,
  PROMISE_RETURNING_METHODS,
  ARRAY_BUFFER_RETURNING_METHODS,
  TYPED_ARRAY_RECEIVER_TYPES,
  ARRAY_RECEIVERS,
  CONSTRUCTOR_RECEIVERS,
  ITERABLE_RECEIVER_TYPES,
  JSON_PARSE_AST_INFO,
  STRING_RECEIVER_TYPES,
  MAP_RECEIVER_TYPES,
  PROMISE_FACTORIES,
  STRING_FACTORIES,
  STRING_RETURNING_METHODS,
  ARRAY_RETURNING_METHODS,
  TYPED_ARRAY_RETURNING_METHODS,
} = require("../constants/ast");
const {
  isIdentifierReference,
  getGlobalReferenceName,
  getMemberPath,
  isDeclared,
  getStaticReferenceKey,
  getPropertyName,
  getStaticPropertyName,
  getParameterBinding,
  getStaticStringValue,
  isStringLiteral,
  visitArray,
  matchesReceiverTypes,
  getReceiverRootName,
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
  if (isStaticMember) {
    const path = getMemberPath(node, context.scope);
    return path === `${astInfo.object}.${astInfo.property}`;
  }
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
  const callerType = callee?.object?.type;
  const excluded = astInfo.excludeCallerTypes?.includes(callerType);
  if (excluded) return false;
  if (!matchesCallee(callee, astInfo)) return false;
  return matchesArguments(node, astInfo, context);
}

function isTypeofGuardTarget(feature, { node, parent }) {
  const isTypeof = parent?.type === "UnaryExpression" && parent.operator === "typeof";
  const isTypeofArgument = isTypeof && parent.argument === node;
  const isMemberArgument = isTypeofArgument && node.type === "MemberExpression";
  if (!isMemberArgument) return false;
  return getFeatureGuardPath(feature) !== null;
}

function isGuardedFeature(feature, context) {
  const { node, scope, guardedGlobals } = context;
  if (!guardedGlobals.size) return false;
  const path = getFeatureGuardPath(feature);
  if (!path) return false;
  if (feature.astInfo.object) return guardedGlobals.has(path);
  const isDirectCall = getMemberPath(node.callee, scope) === path;
  if (isDirectCall) return guardedGlobals.has(path);
  const target = node.callee?.object;
  return isGuardedReceiver(target, feature, path, context);
}

function getAssignedReceiverType(value, context) {
  const kind = getReceiverType(value, context);
  if (kind !== "array") return kind;
  if (!isKnownArray(value, context)) return { kind, depth: null };
  if (context.parent?.kind === "const") return kind;
  return { kind, depth: context.functionDepth };
}

function getReceiverType(node, context) {
  if (!node) return null;
  const literal = getLiteralReceiverType(node);
  if (literal) return literal;
  return getExpressionReceiverType(node, context);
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
  const missingNumber = astInfo.requireNumericArg && !hasNumericArgument(node);
  const missingArgument = missingCause || missingNumber;
  if (missingArgument) return false;
  if (astInfo.requireArrayLikeCall) return isKnownArray(node.callee?.object, context);
  if (astInfo.requireSetLikeCall) return isSetLikeCall(node, context);
  return true;
}

function isKnownArray(value, { scope, functionDepth }) {
  return getReceiverType(value, { scope, functionDepth, stableOnly: true }) === "array";
}

function isGuardedReceiver(target, feature, path, context) {
  const { scope, guardedGlobals } = context;
  if (!target) return false;
  const stringCheck = feature.name === "StringIsWellFormed" && target.type === "Identifier";
  if (stringCheck) {
    const known = getReceiverType(target, context);
    const matches = !known || STRING_RECEIVER_TYPES.has(known);
    return matches && guardedGlobals.has(path);
  }
  const kind = getReceiverType(target, { scope, directOnly: true });
  const builtin = POLYFILL_RECEIVER_BUILTINS[kind];
  const receiver = target.type === "NewExpression" ? getMemberPath(target.callee, scope) : builtin;
  if (!receiver) return false;
  return guardedGlobals.has(`${receiver}.prototype.${feature.astInfo.property}`);
}

function getDirectReceiverType(node, context) {
  const isRaw =
    node.type === "TaggedTemplateExpression" &&
    getMemberPath(node.tag, context.scope) === "String.raw";
  if (isRaw) return "string";
  const isAddition = node.type === "BinaryExpression" && node.operator === "+";
  if (isAddition) {
    const hasString = [node.left, node.right].some((part) =>
      STRING_RECEIVER_TYPES.has(getReceiverType(part, context)),
    );
    return hasString ? "string" : null;
  }
  if (node.type !== "MemberExpression") return null;
  return getMemberReceiverType(node, context);
}

function getMemberReceiverType(node, context) {
  const { object } = node;
  const property = getStaticPropertyName(node);
  if (property === "buffer") return getViewBufferType(object, context);
  const isPromise = property === "promise" && object.type === "CallExpression";
  if (!isPromise) return null;
  const hasPromise = getMemberPath(object.callee, context.scope) === "Promise.withResolvers";
  return hasPromise ? "promise" : null;
}

function getViewBufferType(node, context) {
  if (node.type === "CallExpression") {
    const { callee } = node;
    const kind = getStaticFactoryType(callee.object?.name, getStaticPropertyName(callee), context);
    return TYPED_ARRAY_RECEIVER_TYPES.has(kind) ? "arrayBuffer" : null;
  }
  if (node.type !== "NewExpression") return null;
  return getConstructedBufferType(node, context);
}

function getConstructedBufferType(node, context) {
  const input = node.arguments[0];
  const isView = getMemberPath(node.callee, context.scope) === "DataView";
  const isTypedArray = TYPED_ARRAY_RECEIVER_TYPES.has(getConstructorReceiverType(node, context));
  const usesBuffer = (isView || isTypedArray) && getReceiverType(input, context) === "arrayBuffer";
  if (usesBuffer) return "arrayBuffer";
  if (!isTypedArray) return null;
  const allocates = !input || ["Literal", "ArrayExpression"].includes(input.type);
  return allocates ? "arrayBuffer" : null;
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

function isNamedIdentifierMatch(node, astInfo, context) {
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
  const excluded = astInfo.excludeReceiverTypes;
  const hasExcludedReceiver = excluded?.includes(getReceiverType(node.callee?.object, context));
  if (hasExcludedReceiver) return false;
  if (!isRequiredReceiverMatch(node, astInfo, context)) return false;
  return !isShadowedGlobalReference(node, astInfo, context);
}

function isRequiredReceiverMatch(node, astInfo, context) {
  const needsMap = astInfo.requireMapReceiver;
  const needsIterator = astInfo.requireIteratorReceiver;
  const needsBytes = astInfo.requireUint8ArrayReceiver;
  const needsDate = astInfo.requireDateReceiver;
  const needsReceiver = needsMap || needsIterator || needsBytes || needsDate;
  if (!needsReceiver) return true;
  const kind = getReceiverType(node.callee.object, context);
  if (needsMap) return MAP_RECEIVER_TYPES.has(kind);
  if (needsIterator) return kind === "iterator";
  if (needsDate) return kind === "date";
  return kind === "uint8Array";
}

function hasJSONParseSource(node, context) {
  if (node.type === "CallExpression") return hasSourceReviver(node, context);
  if (node.type === "MemberExpression") {
    if (getStaticPropertyName(node) !== "source") return false;
    return getReceiverType(node.object, context) === "jsonContext";
  }
  if (!isSourceDestructuring(node)) return false;
  const value = context.parent?.init || context.parent?.right;
  return getReceiverType(value, context) === "jsonContext";
}

function getLiteralReceiverType(node) {
  if (node.type === "ArrayExpression") return "array";
  if (node.type === "RestElement") return "array";
  const value = getStaticStringValue(node);
  if (value !== null) return getStringReceiverType(value);
  if (node.type === "TemplateLiteral") return "string";
  if (node.type === "ImportExpression") return "promise";
  return null;
}

function getExpressionReceiverType(node, context) {
  const isGenerator = node.generator && !node.async;
  if (isGenerator) return "generatorFunction";
  if (node.type === "NewExpression") return getConstructorReceiverType(node, context);
  if (node.type === "CallExpression") return getCallReceiverType(node, context);
  if (node.type === "ChainExpression") return getReceiverType(node.expression, context);
  if (context.directOnly) return getDirectReceiverType(node, context);
  const key = getStaticReferenceKey(node);
  if (!key) return null;
  return getKnownReceiverType(key, context);
}

function getCallReceiverType(node, context) {
  const callee = node.callee;
  if (getReceiverType(callee, context) === "generatorFunction") return "iterator";
  const builtin = getBuiltinCallReceiverType(node, context);
  if (builtin) return builtin;
  if (callee?.type !== "MemberExpression") return null;
  const method = getStaticPropertyName(callee);
  const staticKind = getStaticFactoryType(callee.object?.name, method, context);
  if (staticKind) return staticKind;
  return getInstanceCallReceiverType(node, method, context);
}

function getInstanceCallReceiverType(node, method, context) {
  const { callee } = node;
  const kind = getReceiverType(callee.object, context);
  const isReplace = method === "replace" || method === "replaceAll";
  if (isReplace) return getReplacementType(kind, node.arguments[0]);
  const isIterable =
    matchesReceiverTypes(kind, ITERABLE_RECEIVER_TYPES) ||
    STRING_RECEIVER_TYPES.has(kind) ||
    kind === "iterator";
  const isSymbolIterator = isIterable && isIteratorSymbolCall(callee, context);
  if (isSymbolIterator) return "iterator";
  return getMethodResultType(kind, method);
}

function getReplacementType(kind, search) {
  if (!STRING_RECEIVER_TYPES.has(kind)) return null;
  const isLiteral = search?.type === "Literal" || search?.type === "TemplateLiteral";
  return isLiteral ? "string" : null;
}

function getKnownReceiverType(key, context) {
  const rootName = getReceiverRootName(key);
  let scope = context.scope;

  while (scope) {
    const receiver = scope.receiverTypes.get(key);
    if (receiver) return readReceiverType(receiver, context);
    const ownsReceiver = rootName ? scope.names.has(rootName) : scope.ownsThis;
    if (ownsReceiver) return null;
    const crossesFunction = context.localOnly && scope.isFunction;
    if (crossesFunction) return null;
    scope = scope.parent;
  }

  return null;
}

function readReceiverType(receiver, context) {
  if (receiver.kind !== "array") return receiver;
  const captured = context.stableOnly && receiver.depth !== context.functionDepth;
  return captured ? null : receiver.kind;
}

function getConstructorReceiverType(node, context) {
  const name = node.callee?.name;
  if (isShadowed(name, context)) return null;
  return CONSTRUCTOR_RECEIVERS.get(name) ?? null;
}

function getBuiltinCallReceiverType(node, context) {
  const isAsyncCall = node.callee?.async && !node.callee.generator;
  if (isAsyncCall) return "promise";
  const name = node.callee?.name;
  if (isShadowed(name, context)) return null;
  if (name === "Array") return "array";
  if (name !== "String") return null;
  return getStringArgumentType(node.arguments[0]);
}

function getStringArgumentType(argument) {
  if (!argument) return "emptyString";
  if (isStringLiteral(argument)) return getStringReceiverType(argument.value);
  return "string";
}

function getStringReceiverType(value) {
  if (value === "") return "emptyString";
  return "nonemptyString";
}

function getStaticFactoryType(name, method, context) {
  if (isShadowed(name, context)) return null;
  const path = `${name}.${method}`;
  if (PROMISE_FACTORIES.has(path)) return "promise";
  if (STRING_FACTORIES.has(path)) return "string";
  const iterator = name === "Iterator" && STATIC_ITERATOR_FACTORIES.has(method);
  if (iterator) return "iterator";
  return getArrayFactoryType(name, method);
}

function isShadowed(name, context) {
  if (!name) return true;
  return isDeclared(context.scope, name);
}

function getArrayFactoryType(name, method) {
  const byteFactory = method === "fromBase64" || method === "fromHex";
  const createsBytes = name === "Uint8Array" && byteFactory;
  if (createsBytes) return "uint8Array";
  const arrayFactory = method === "from" || method === "of";
  if (!arrayFactory) return null;
  return ARRAY_RECEIVERS.get(name) ?? null;
}

function isIteratorSymbolCall(callee, context) {
  if (!callee.computed) return false;
  const property = callee.property;
  if (property?.type !== "MemberExpression") return false;
  if (property.object?.name !== "Symbol") return false;
  if (getStaticPropertyName(property) !== "iterator") return false;
  return !isDeclared(context.scope, "Symbol");
}

function getMethodResultType(kind, method) {
  if (kind === "iterator") return getIteratorMethodResult(method);
  const isIterable = matchesReceiverTypes(kind, ITERABLE_RECEIVER_TYPES);
  const isFactory = isIterable && ITERATOR_FACTORIES.has(method);
  if (isFactory) return "iterator";
  const returnsArray = kind === "array" && ARRAY_RETURNING_METHODS.has(method);
  if (returnsArray) return "array";
  const isTypedArray = matchesReceiverTypes(kind, TYPED_ARRAY_RECEIVER_TYPES);
  const returnsTypedArray = isTypedArray && TYPED_ARRAY_RETURNING_METHODS.has(method);
  if (returnsTypedArray) return kind;
  return getBuiltinMethodResultType(kind, method);
}

function getIteratorMethodResult(method) {
  if (ITERATOR_RETURNING_HELPERS.has(method)) return "iterator";
  if (method === "toArray") return "array";
  return null;
}

function getBuiltinMethodResultType(kind, method) {
  if (STRING_RECEIVER_TYPES.has(kind)) {
    if (method === "matchAll") return "iterator";
    return STRING_RETURNING_METHODS.has(method) ? "string" : null;
  }
  const returnsPromise = kind === "promise" && PROMISE_RETURNING_METHODS.has(method);
  if (returnsPromise) return "promise";
  const returnsBuffer = kind === "arrayBuffer" && ARRAY_BUFFER_RETURNING_METHODS.has(method);
  if (returnsBuffer) return "arrayBuffer";
  return null;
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

function getFeatureGuardPath({ name, astInfo }) {
  if (!astInfo.property) return null;
  if (astInfo.jsonParseSource) return null;
  if (astInfo.object) return `${astInfo.object}.${astInfo.property}`;
  const builtin = name.match(FEATURE_BUILTIN)?.[0];
  if (!builtin) return null;
  return `${builtin}.prototype.${astInfo.property}`;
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

function hasNumericArgument(node) {
  if (node.arguments?.length !== 1) return false;
  const [arg] = node.arguments;
  const negative = arg.type === "UnaryExpression" && arg.operator === "-";
  const value = negative ? arg.argument : arg;
  const literal = value?.type === "Literal";
  if (!literal) return false;
  const numeric = typeof value.value === "number";
  return numeric;
}

function isSetLikeCall(node, context) {
  const receiver = node.callee?.object;
  if (!receiver) return false;
  const kind = getReceiverType(receiver, context);
  if (kind) return kind === "set";
  if (receiver.type !== "Identifier") return false;
  const name = receiver.name.toLowerCase();
  if (COMMON_NON_SET_NAMES.has(name)) return false;
  const prefix = name.startsWith("set");
  const suffix = name.endsWith("set");
  return prefix || suffix;
}

module.exports = {
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  isNativeJSONParseCall,
  checkMap,
  isTypeofGuardTarget,
  isGuardedFeature,
  getAssignedReceiverType,
  getReceiverType,
};
