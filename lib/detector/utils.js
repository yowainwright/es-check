const {
  COMMONJS,
  GLOBAL_BUILTIN_NAMES,
  OBJECT_DEFINE_PROPERTY,
  FUNCTION_SCOPE_TYPES,
  NAMED_DECLARATION_TYPES,
  DECLARATION_ID_PARENT_TYPES,
  IMPORT_LOCAL_PARENT_TYPES,
  PROPERTY_KEY_PARENT_TYPES,
  LABEL_PARENT_TYPES,
  CHILD_KEYS,
} = require("../constants/ast");

function createProgramScope(ast) {
  const scope = createScope();
  collectDirectLexicalDeclarations(ast.body, scope);
  collectHoistedDeclarations(ast, scope.names);
  return scope;
}

function createFunctionScope(node, parentScope) {
  const scope = createScope(parentScope);
  scope.isFunction = true;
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
  const declaration = node.init || node.left;
  const isLexicalDeclaration =
    declaration?.type === "VariableDeclaration" && declaration.kind !== "var";
  if (!isLexicalDeclaration) return parentScope;
  const scope = createScope(parentScope);
  addVariableNames(declaration, scope.names);
  recordConstants(declaration, scope);
  return scope;
}

function createSwitchScope(node, parentScope) {
  const scope = createScope(parentScope);
  visitArray(node.cases, (switchCase) => {
    collectDirectLexicalDeclarations(switchCase.consequent, scope);
  });
  return scope;
}

function createBlockScope(node, parentScope) {
  const scope = createScope(parentScope);
  collectDirectLexicalDeclarations(node.body, scope);
  if (node.type === "StaticBlock") collectHoistedDeclarations(node, scope.names, false);
  return scope;
}

function isCommonJSHeader(node, scope) {
  if (isPlainAssignment(node)) return isExportInitializer(node, scope);
  if (node?.type !== "CallExpression") return false;
  if (node.arguments.length !== 3) return false;
  if (getMemberPath(node.callee, scope) !== OBJECT_DEFINE_PROPERTY) return false;
  const [target, key, descriptor] = node.arguments;
  if (getMemberPath(target, scope) !== COMMONJS.exportObject) return false;
  if (getStaticStringValue(key) !== COMMONJS.moduleMarker) return false;
  return isModuleMarkerDescriptor(descriptor);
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
  const callee = unwrapChain(node.callee);
  if (astInfo.callee) return getMatchingIdentifierName(callee, astInfo.callee);
  if (!astInfo.object) return null;

  const object = callee?.object;
  if (object?.type === "MemberExpression") {
    return getMatchingIdentifierName(object.object, astInfo.object);
  }
  const receiver = object || callee;
  return getMatchingIdentifierName(receiver, astInfo.object);
}

function getMemberPath(expression, scope) {
  const node = unwrapChain(expression);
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

function unwrapChain(node) {
  if (node?.type === "ChainExpression") return node.expression;
  return node;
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
  const builtin = object === "globalThis" && GLOBAL_BUILTIN_NAMES.has(property);
  if (builtin) return property;
  return `${object}.${property}`;
}

function getPropertyName(property) {
  return getStaticPropertyName(property, property.key) ?? property.key?.value;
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
  return isModuleMarkerValue(property.value);
}

function isExportInitializer(node, scope) {
  let value = node;
  while (isPlainAssignment(value)) {
    const path = getMemberPath(value.left, scope);
    if (!path?.startsWith(COMMONJS.exportPrefix)) return false;
    value = value.right;
    if (path === COMMONJS.markerPath) return isModuleMarkerValue(value);
  }
  if (value.operator !== "void") return false;
  return isLiteralZero(value.argument);
}

function isModuleMarkerValue(node) {
  if (node.type === "Literal") return node.value === true;
  return isUnaryNot(node) && isLiteralZero(node.argument);
}

function isLiteralZero(node) {
  if (node.type !== "Literal") return false;
  return node.value === 0;
}

function createScope(parent = null) {
  return { parent, names: new Set(), initializers: new Map() };
}

function recordConstants(declaration, scope) {
  if (declaration.kind !== "const") return;
  visitArray(declaration.declarations, ({ id, init }) => {
    const direct = id.type === "Identifier" && init;
    if (direct) scope.initializers.set(id.name, init);
  });
}

function collectDirectLexicalDeclarations(statements, scope) {
  const { names } = scope;
  visitArray(statements, (statement) => {
    const declaration = statement.declaration || statement;
    if (statement.type === "ImportDeclaration") {
      addImportNames(statement, names);
      return;
    }

    if (declaration.type === "VariableDeclaration") {
      if (declaration.kind !== "var") addVariableNames(declaration, names);
      recordConstants(declaration, scope);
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
  if (!NAMED_DECLARATION_TYPES.has(node.type)) return;
  const name = node.id?.name;
  if (name) names.add(name);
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

module.exports = {
  createProgramScope,
  createFunctionScope,
  createCatchScope,
  createClassBodyScope,
  createLoopScope,
  createSwitchScope,
  createBlockScope,
  isDeclared,
  addPatternNames,
  visitPatternChildren,
  isIdentifierReference,
  getGlobalReferenceName,
  isCommonJSHeader,
  unwrapChain,
  getMemberPath,
  getPropertyPath,
  getPropertyName,
  getStaticPropertyName,
  getParameterBinding,
  isPlainAssignment,
  isUnaryNot,
  getStaticStringValue,
  isStringLiteral,
  isNodeRecord,
  visitChildNodes,
  visitArray,
};
