const {
  FUNCTION_SCOPE_TYPES,
  DECLARATION_ID_PARENT_TYPES,
  IMPORT_LOCAL_PARENT_TYPES,
  PROPERTY_KEY_PARENT_TYPES,
  LABEL_PARENT_TYPES,
  CHILD_KEYS,
  GLOBAL_BUILTIN_NAMES,
  EQUALITY_OPERATORS,
  TYPED_ARRAY_RECEIVER_TYPES,
  MAP_RECEIVER_TYPES,
} = require("../constants/ast");

function createProgramScope(ast) {
  const scope = createThisScope(null);
  collectDirectLexicalDeclarations(ast.body, scope.names);
  collectHoistedDeclarations(ast, scope.names);
  recordGeneratorDeclarations(ast.body, scope);
  return scope;
}

function createFunctionScope(node, parentScope) {
  const scope = createScope(parentScope);
  const named = node.type === "FunctionExpression" && node.id?.name;
  if (named) scope.names.add(node.id.name);
  visitArray(node.params, (param) => addPatternNames(param, scope.names));
  collectHoistedDeclarations(node.body, scope.names);
  return scope;
}

function createCatchScope(node, parentScope) {
  const scope = createScope(parentScope);
  addPatternNames(node.param, scope.names);
  return scope;
}

function createClassBodyScope(parentScope, classNode) {
  const scope = createScope(parentScope);
  if (classNode.id?.name) scope.names.add(classNode.id.name);
  return scope;
}

function createLoopScope(node, parentScope) {
  const scope = createScope(parentScope);
  const declaration = node.init || node.left;
  const isLexicalDeclaration =
    declaration?.type === "VariableDeclaration" && declaration.kind !== "var";
  if (isLexicalDeclaration) addVariableNames(declaration, scope.names);
  return scope;
}

function createSwitchScope(node, parentScope) {
  const scope = createScope(parentScope);
  visitArray(node.cases, (switchCase) => {
    collectDirectLexicalDeclarations(switchCase.consequent, scope.names);
  });
  return scope;
}

function createBlockScope(node, parentScope) {
  const scope = createScope(parentScope);
  collectDirectLexicalDeclarations(node.body, scope.names);
  if (node.type === "StaticBlock") collectHoistedDeclarations(node, scope.names, false);
  recordGeneratorDeclarations(node.body, scope);
  return scope;
}

function createThisScope(parent) {
  const scope = createScope(parent);
  scope.ownsThis = true;
  return scope;
}

function recordTopLevelAssignment(node, context) {
  if (!context.assignmentScope) return;
  if (!isPlainAssignment(node)) return;
  const names = new Set();
  addPatternNames(node.left, names);
  for (const name of names) {
    if (GLOBAL_BUILTIN_NAMES.has(name)) context.assignmentScope.names.add(name);
  }
}

function createReceiverFlowContext(context, node) {
  const branch = createReceiverBranchContext(context, node);
  branch.assignmentScope = context.assignmentScope;
  branch.receiverFlow = createReceiverFlow(branch.scope);
  branch.loopLabels = [];
  return branch;
}

function createReceiverFlow(scope) {
  return { scope, exits: new Map() };
}

function finishReceiverFlow(context, flow, incoming) {
  flow.exits.forEach(({ type, label, scope }) => {
    recordReceiverCompletion(context, type, label, scope);
  });
  mergeReceiverScopes(context.scope, incoming);
  return incoming.length > 0;
}

function getLoopReceiverPaths(context, continues, labels) {
  const flow = context.receiverFlow;
  const breaks = consumeReceiverExits(flow, "BreakStatement", labels);
  const resumed = consumeReceiverExits(flow, "ContinueStatement", labels);
  const normal = continues ? [context.scope] : [];
  const iterations = normal.concat(resumed);
  return { breaks, iterations };
}

function consumeReceiverExits(flow, type, labels = [], allowUnlabeled = true) {
  const scopes = new Set();
  flow.exits.forEach((exit, key) => {
    const matchesType = exit.type === type;
    const matchesLabel = labels.includes(exit.label) || (allowUnlabeled && !exit.label);
    const matches = matchesType && matchesLabel;
    if (!matches) return;
    scopes.add(exit.scope);
    flow.exits.delete(key);
  });
  return Array.from(scopes);
}

function recordReceiverCompletion(context, type, label, scope) {
  if (context.reachable === false) return;
  const flow = context.receiverFlow;
  if (!flow) return;
  let target = scope;
  while (target.names !== flow.scope.names) target = target.parent;
  const key = `${type}:${label || ""}`;
  const existing = flow.exits.get(key);
  if (existing) {
    mergeReceiverScopes(existing.scope, [existing.scope, target]);
    return;
  }
  const snapshot = cloneScope(target);
  flow.exits.set(key, { type, label, scope: snapshot });
}

function mergeReceiverScopes(scope, branches) {
  if (!scope) return;
  if (branches.length === 0) return;
  const counts = new Map();
  visitArray(branches, (branch) => countReceivers(branch, counts));
  const receiverTypes = new Map();
  counts.forEach(({ kind, count }, key) => {
    if (count === branches.length) receiverTypes.set(key, kind);
  });
  scope.receiverTypes = receiverTypes;
  const parents = branches.map((branch) => branch.parent);
  mergeReceiverScopes(scope.parent, parents);
}

function mergeGuardedGlobals(existing, names) {
  if (names.size === 0) return existing;
  const merged = new Set(existing);
  for (const name of names) merged.add(name);
  return merged;
}

function copyThisReceivers(target, source) {
  const isThisKey = ([key]) => key === "this" || key.startsWith("this.");
  target.receiverTypes = new Map(Array.from(source.receiverTypes).filter(isThisKey));
}

function createAssignmentChildContext(context, parent, newFunctionDepth) {
  const childContext = createChildContext(context, parent, newFunctionDepth);
  childContext.assignmentScope = context.assignmentScope;
  return childContext;
}

function createReceiverBranchContext(
  context,
  parent = context.parent,
  depth = context.functionDepth,
) {
  const child = createChildContext(context, parent, depth);
  child.scope = cloneScope(context.scope);
  return child;
}

function cloneScope(scope) {
  if (!scope) return null;
  const parent = cloneScope(scope.parent);
  const receiverTypes = new Map(scope.receiverTypes);
  return Object.assign({}, scope, { parent, receiverTypes });
}

function createChildContext(context, parent, functionDepth) {
  return Object.assign({}, context, { functionDepth, parent, assignmentScope: null });
}

function getReceiverScopeState(scope) {
  if (!scope) return null;
  const receivers = Array.from(scope.receiverTypes).sort();
  const names = Array.from(scope.names).sort();
  const parent = getReceiverScopeState(scope.parent);
  return [receivers, names, scope.ownsThis, parent];
}

function getLogicalRightGuardNames(node, scope) {
  if (node.operator === "??") return new Set();
  const whenTrue = node.operator === "&&";
  return getTypeofGuardNames(node.left, whenTrue, scope);
}

function getTypeofGuardNames(node, branchValue, scope) {
  const names = new Set();
  collectBranchTypeofNames(node, branchValue, names);
  return removeDeclaredGuards(names, scope);
}

function getReceiverTrackingScope(key, context) {
  const rootName = getReceiverRootName(key);
  let scope = context.scope;
  while (scope.parent) {
    const ownsReceiver = rootName ? scope.names.has(rootName) : scope.ownsThis;
    if (ownsReceiver) return scope;
    scope = scope.parent;
  }
  return scope;
}

function isCommonJSHeader(node, scope) {
  if (isPlainAssignment(node)) return isExportInitializer(node, scope);
  if (node?.type !== "CallExpression") return false;
  if (node.arguments.length !== 3) return false;
  if (getMemberPath(node.callee, scope) !== "Object.defineProperty") return false;
  const [target, key, descriptor] = node.arguments;
  if (getMemberPath(target, scope) !== "exports") return false;
  if (getStaticStringValue(key) !== "__esModule") return false;
  return isModuleMarkerDescriptor(descriptor);
}

function isBooleanLiteral(node, value) {
  if (node?.type !== "Literal") return false;
  return node.value === value;
}

function matchesReceiverTypes(kind, types) {
  if (!Array.isArray(kind)) return types.has(kind);
  return kind.every((receiver) => types.has(receiver));
}

function getReceiverRootName(key) {
  const rootName = key.split(".")[0];
  if (rootName === "this") return null;
  return rootName;
}

function addPatternNames(pattern, names) {
  if (!pattern) return;
  if (pattern.type === "Identifier") {
    names.add(pattern.name);
    return;
  }
  visitPatternChildren(pattern, (child) => addPatternNames(child, names));
}

function visitPatternChildren(pattern, visit) {
  if (pattern.type === "RestElement") return visit(pattern.argument);
  if (pattern.type === "AssignmentPattern") return visit(pattern.left);
  if (pattern.type === "ArrayPattern") return visitArray(pattern.elements, visit);
  if (pattern.type !== "ObjectPattern") return;
  visitArray(pattern.properties, (property) => {
    const child = property.type === "RestElement" ? property.argument : property.value;
    visit(child);
  });
}

function isIdentifierReference(node, parent) {
  if (!parent) return true;
  const { type } = parent;
  if (DECLARATION_ID_PARENT_TYPES.has(type)) return parent.id !== node;
  if (LABEL_PARENT_TYPES.has(type)) return parent.label !== node;
  if (IMPORT_LOCAL_PARENT_TYPES.has(type)) {
    if (parent.local === node) return false;
    return parent.imported !== node;
  }
  if (type === "MemberExpression") return isMemberExpressionReference(node, parent);
  if (PROPERTY_KEY_PARENT_TYPES.has(type)) return isPropertyReference(node, parent);
  return true;
}

function getGlobalReferenceName(node, astInfo) {
  if (astInfo.name) return getMatchingIdentifierName(node, astInfo.name);
  const { callee } = node;
  if (astInfo.callee) return getMatchingIdentifierName(callee, astInfo.callee);
  if (!astInfo.object) return null;

  const object = callee?.object;
  if (object?.type === "MemberExpression") {
    return getMatchingIdentifierName(object.object, astInfo.object);
  }
  const receiver = object || callee;
  return getMatchingIdentifierName(receiver, astInfo.object);
}

function getMemberPath(node, scope) {
  if (node?.type === "Identifier") {
    if (isDeclared(scope, node.name)) return null;
    return node.name;
  }
  if (node?.type !== "MemberExpression") return null;

  const objectPath = getMemberPath(node.object, scope);
  const propertyName = getStaticPropertyName(node);
  if (!propertyName) return null;
  return getPropertyPath(objectPath, propertyName);
}

function isDeclared(scope, name) {
  let current = scope;
  while (current) {
    if (current.names.has(name)) return true;
    current = current.parent;
  }
  return false;
}

function getPropertyPath(object, property) {
  if (!object) return null;
  if (property.includes(".")) return null;
  return `${object}.${property}`;
}

function getStaticReferenceKey(node) {
  if (!node) return null;

  if (node.type === "Identifier") return node.name;
  if (node.type === "ThisExpression") return "this";
  if (node.type !== "MemberExpression") return null;
  const objectKey = getStaticReferenceKey(node.object);
  const propertyName = getStaticPropertyKey(node, node.property);
  const hasStaticMemberPath = Boolean(objectKey && propertyName);
  if (!hasStaticMemberPath) return null;

  return `${objectKey}.${propertyName}`;
}

function getPropertyName(property) {
  return getStaticPropertyName(property, property.key) ?? property.key?.value;
}

function getStaticPropertyKey(node, property) {
  if (property?.type === "PrivateIdentifier") return `#${property.name}`;
  const name = getStaticPropertyName(node, property);
  if (name == null) return null;
  return JSON.stringify(name);
}

function getStaticPropertyName(node, property = node?.property) {
  if (!property) return null;
  if (property.type === "PrivateIdentifier") return null;
  if (!node.computed) return property.name;
  if (property.type !== "Literal") return null;
  return String(property.value);
}

function getParameterBinding(parameter) {
  const hasDefault = parameter?.type === "AssignmentPattern";
  return hasDefault ? parameter.left : parameter;
}

function isPlainAssignment(node) {
  const assignment = node?.type === "AssignmentExpression";
  if (!assignment) return false;
  return node.operator === "=";
}

function isUnaryNot(node) {
  const unary = node.type === "UnaryExpression";
  const negated = node.operator === "!";
  return unary && negated;
}

function getStaticStringValue(node) {
  if (isStringLiteral(node)) return node.value;
  const isStaticTemplate = node?.type === "TemplateLiteral" && node.expressions.length === 0;
  if (!isStaticTemplate) return null;
  return node.quasis[0].value.cooked ?? null;
}

function isStringLiteral(node) {
  if (node?.type !== "Literal") return false;
  const isString = typeof node.value === "string";
  return isString;
}

function isNodeRecord(node) {
  if (!node) return false;
  const nodeType = typeof node;
  return nodeType === "object";
}

function visitChildNodes(node, visitor) {
  for (const key of CHILD_KEYS) {
    const child = node[key];
    if (Array.isArray(child)) {
      child.forEach((item) => {
        if (item?.type) visitor(item);
      });
    } else if (child?.type) {
      visitor(child);
    }
  }
}

function visitArray(items, visitor) {
  if (!Array.isArray(items)) return;

  let index = 0;
  while (index < items.length) {
    visitor(items[index], index);
    index += 1;
  }
}

function isModuleMarkerDescriptor(node) {
  if (node.properties?.length !== 1) return false;
  const [property] = node.properties;
  if (getPropertyName(property) !== "value") return false;
  return isBooleanLiteral(property.value, true);
}

function isExportInitializer(node, scope) {
  let value = node;
  while (isPlainAssignment(value)) {
    const path = getMemberPath(value.left, scope);
    if (!path?.startsWith("exports.")) return false;
    value = value.right;
    if (path === "exports.__esModule") return isBooleanLiteral(value, true);
  }
  if (value.operator !== "void") return false;
  const zero = value.argument.type === "Literal" && value.argument.value === 0;
  return zero;
}

function recordGeneratorDeclarations(statements, scope) {
  visitArray(statements, (statement) => {
    const declaration = statement.declaration || statement;
    if (declaration.type !== "FunctionDeclaration") return;
    const name = declaration.id?.name;
    if (!name) return;
    const isGenerator = declaration.generator && !declaration.async;
    if (isGenerator) scope.receiverTypes.set(name, "generatorFunction");
    else scope.receiverTypes.delete(name);
  });
}

function createScope(parent = null) {
  return {
    parent,
    names: new Set(),
    receiverTypes: new Map(),
    ownsThis: false,
    isFunction: false,
    receiverExits: null,
  };
}

function collectDirectLexicalDeclarations(statements, names) {
  visitArray(statements, (statement) => {
    const declaration = statement.declaration || statement;
    if (statement.type === "ImportDeclaration") {
      addImportNames(statement, names);
      return;
    }

    if (declaration.type === "VariableDeclaration") {
      if (declaration.kind !== "var") addVariableNames(declaration, names);
      return;
    }

    addDeclarationName(declaration, names);
  });
}

function collectHoistedDeclarations(node, names, hoistFunctions = true) {
  if (!isNodeRecord(node)) return;
  const isVar = node.type === "VariableDeclaration" && node.kind === "var";
  if (isVar) {
    addVariableNames(node, names);
    return;
  }
  const hoist = hoistFunctions && node.type === "FunctionDeclaration";
  if (hoist) addDeclarationName(node, names);
  if (FUNCTION_SCOPE_TYPES.has(node.type)) return;
  visitChildNodes(node, (child) => {
    if (child.type === "StaticBlock") return;
    collectHoistedDeclarations(child, names, hoistFunctions);
  });
}

function addDeclarationName(node, names) {
  const named = node.type === "FunctionDeclaration" || node.type === "ClassDeclaration";
  const name = node.id?.name;
  const shouldAdd = named && name;
  if (shouldAdd) names.add(name);
}

function addVariableNames(node, names) {
  visitArray(node.declarations, (declaration) => {
    addPatternNames(declaration.id, names);
  });
}

function addImportNames(node, names) {
  visitArray(node.specifiers, (specifier) => {
    if (specifier.local?.name) names.add(specifier.local.name);
  });
}

function isMemberExpressionReference(node, parent) {
  const isObject = parent.object === node;
  if (isObject) return true;
  return Boolean(parent.computed);
}

function isPropertyReference(node, parent) {
  if (parent.key !== node) return true;
  if (parent.computed) return true;
  const shorthand = parent.type === "Property" && parent.shorthand;
  if (!shorthand) return false;
  return parent.value === node;
}

function getMatchingIdentifierName(node, expectedName) {
  if (node?.type !== "Identifier") return null;
  if (node.name !== expectedName) return null;
  return expectedName;
}

function countReceivers(scope, counts) {
  scope.receiverTypes.forEach((kind, key) => {
    const previous = counts.get(key);
    const mergedKind = getMergedReceiverType(previous?.kind, kind);
    if (mergedKind) {
      previous.kind = mergedKind;
      previous.count += 1;
      return;
    }
    counts.set(key, { kind, count: 1 });
  });
}

function getMergedReceiverType(before, after) {
  if (before === after) return before;
  if (after.kind === "array") return mergeArrayReceivers(before, after);
  const bothMaps = MAP_RECEIVER_TYPES.has(before) && MAP_RECEIVER_TYPES.has(after);
  if (bothMaps) return "mapLike";
  const bothTypedArrays =
    matchesReceiverTypes(before, TYPED_ARRAY_RECEIVER_TYPES) &&
    matchesReceiverTypes(after, TYPED_ARRAY_RECEIVER_TYPES);
  if (!bothTypedArrays) return null;
  const kinds = [].concat(before, after);
  return Array.from(new Set(kinds)).sort();
}

function mergeArrayReceivers(before, after) {
  if (before?.kind !== "array") return null;
  if (before.depth === after.depth) return before;
  return { kind: "array", depth: null };
}

function collectBranchTypeofNames(node, branchValue, names) {
  const isNotNode = !isNodeRecord(node);
  if (isNotNode) return;

  if (isUnaryNot(node)) {
    collectBranchTypeofNames(node.argument, !branchValue, names);
    return;
  }
  if (addTypeofComparisonName(node, branchValue, names)) return;
  if (node.type === "ConditionalExpression") {
    collectConditionalTypeofNames(node, branchValue, names);
    return;
  }
  if (node.type === "SequenceExpression") {
    collectBranchTypeofNames(node.expressions.at(-1), branchValue, names);
    return;
  }
  if (isPlainAssignment(node)) {
    collectBranchTypeofNames(node.right, branchValue, names);
    return;
  }
  if (shouldSkipBranchGuard(node, branchValue)) return;

  visitChildNodes(node, (child) => {
    collectBranchTypeofNames(child, branchValue, names);
  });
}

function collectConditionalTypeofNames(node, branchValue, names) {
  if (!branchValue) return;

  if (isBooleanLiteral(node.alternate, false)) {
    collectBranchTypeofNames(node.consequent, true, names);
    return;
  }

  if (isBooleanLiteral(node.consequent, false)) {
    collectBranchTypeofNames(node.alternate, true, names);
  }
}

function addTypeofComparisonName(node, branchValue, names) {
  const comparison = getTypeofComparison(node);
  if (!comparison) return false;

  const guardedBranch = getTypeofComparisonGuardBranch(comparison);
  if (guardedBranch === branchValue) {
    names.add(comparison.name);
  }
  return true;
}

function getTypeofComparison(node) {
  if (node.type !== "BinaryExpression") return null;

  const leftComparison = getTypeofComparisonSide(node.left, node.right);
  if (leftComparison) {
    return normalizeTypeofComparison(leftComparison, node.operator);
  }

  const rightComparison = getTypeofComparisonSide(node.right, node.left);
  if (rightComparison) {
    return normalizeTypeofComparison(rightComparison, node.operator, true);
  }
  return getBooleanTypeofComparison(node);
}

function getBooleanTypeofComparison(node) {
  if (!EQUALITY_OPERATORS.has(node.operator)) return null;

  const isLeftBoolean = typeof node.left.value === "boolean";
  const valueNode = isLeftBoolean ? node.left : node.right;
  const expression = isLeftBoolean ? node.right : node.left;
  const isBoolean = valueNode.type === "Literal" && typeof valueNode.value === "boolean";
  if (!isBoolean) return null;

  const comparison = getTypeofComparison(expression);
  if (!comparison) return null;
  const isEqual = isEqualOperator(node.operator);
  const preservesPolarity = isEqual === valueNode.value;
  const guardedBranch = getTypeofComparisonGuardBranch(comparison) === preservesPolarity;
  const operator = guardedBranch ? "!==" : "===";
  return { name: comparison.name, value: "undefined", operator };
}

function getTypeofComparisonGuardBranch(comparison) {
  const isEqual = isEqualOperator(comparison.operator);
  const isUndefined = comparison.value === "undefined";
  if (isUndefined) return !isEqual;
  return isEqual;
}

function isEqualOperator(operator) {
  const strict = operator === "===";
  const loose = operator === "==";
  return strict || loose;
}

function normalizeTypeofComparison(comparison, operator, isReversed = false) {
  if (EQUALITY_OPERATORS.has(operator)) {
    return Object.assign({}, comparison, { operator });
  }

  const isRelational = operator === "<" || operator === ">";
  const isMinifiedGuard = isRelational && comparison.value === "u";
  if (!isMinifiedGuard) return null;

  const isUndefined = (operator === ">") !== isReversed;
  const normalizedOperator = isUndefined ? "===" : "!==";
  return Object.assign({}, comparison, { value: "undefined", operator: normalizedOperator });
}

function getTypeofComparisonSide(typeofNode, valueNode) {
  const isTypeof = typeofNode.type === "UnaryExpression" && typeofNode.operator === "typeof";
  if (!isTypeof) return null;
  const value = getStaticStringValue(valueNode);
  if (value === null) return null;

  const target = getTypeofTarget(typeofNode.argument);
  if (!target) return null;
  return { name: target, value };
}

function getTypeofTarget(argument) {
  const targetPath = getMemberPath(argument, null);
  if (!targetPath) return null;

  const rootName = targetPath.split(".")[0];
  const isGlobalTarget = GLOBAL_BUILTIN_NAMES.has(rootName);
  if (!isGlobalTarget) return null;
  return targetPath;
}

function removeDeclaredGuards(names, scope) {
  names.forEach((name) => {
    const rootName = name.split(".")[0];
    if (isDeclared(scope, rootName)) names.delete(name);
  });
  return names;
}

function shouldSkipBranchGuard(node, branchValue) {
  if (node.type !== "LogicalExpression") return true;
  if (node.operator === "&&") return !branchValue;
  if (node.operator === "||") return branchValue;
  return true;
}

module.exports = {
  createProgramScope,
  createFunctionScope,
  createCatchScope,
  createClassBodyScope,
  createLoopScope,
  createSwitchScope,
  createBlockScope,
  createThisScope,
  isDeclared,
  addPatternNames,
  visitPatternChildren,
  isIdentifierReference,
  getGlobalReferenceName,
  isCommonJSHeader,
  getMemberPath,
  getPropertyPath,
  getStaticReferenceKey,
  getPropertyName,
  getStaticPropertyKey,
  getStaticPropertyName,
  getParameterBinding,
  isPlainAssignment,
  isUnaryNot,
  getStaticStringValue,
  isStringLiteral,
  isNodeRecord,
  visitChildNodes,
  visitArray,
  recordTopLevelAssignment,
  createReceiverFlowContext,
  createReceiverFlow,
  finishReceiverFlow,
  getLoopReceiverPaths,
  consumeReceiverExits,
  recordReceiverCompletion,
  mergeReceiverScopes,
  mergeGuardedGlobals,
  copyThisReceivers,
  createAssignmentChildContext,
  createReceiverBranchContext,
  cloneScope,
  createChildContext,
  getReceiverScopeState,
  getLogicalRightGuardNames,
  getTypeofGuardNames,
  getReceiverTrackingScope,
  isBooleanLiteral,
  matchesReceiverTypes,
  getReceiverRootName,
};
