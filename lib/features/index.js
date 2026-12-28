const { ES_FEATURES, ES_GLOBAL_MIN_VERSION } = require("../constants");
const { FUNCTION_SCOPE_TYPES, BLOCK_SCOPE_TYPES, LOOP_SCOPE_TYPES } = require("../constants/ast");
const {
  createProgramScope,
  createFunctionScope,
  createCatchScope,
  createClassBodyScope,
  createLoopScope,
  createSwitchScope,
  createBlockScope,
  isIdentifierReference,
  isPlainAssignment,
  unwrapChain,
  getMemberPath,
  getStaticPropertyName,
  getParameterBinding,
  visitChildNodes,
  visitArray,
} = require("../detector/utils");
const {
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  isNativeJSONParseCall,
  checkMap,
  getBuiltinReceiver,
} = require("./utils");

const featuresByNodeType = buildFeatureIndex(ES_FEATURES);

function detectFeaturesFromAST(ast, sourceCode, featureReceivers) {
  const foundFeatures = Object.create(null);
  const remaining = new Set(Object.keys(ES_FEATURES));
  const remainingGlobals = new Set(Object.keys(ES_GLOBAL_MIN_VERSION));
  for (const key of remaining) foundFeatures[key] = false;
  for (const key of remainingGlobals) foundFeatures[key] = false;
  const scope = createProgramScope(ast);
  const state = { foundFeatures, remaining, remainingGlobals, sourceCode, featureReceivers };
  traverseFeatures(ast, { scope, isTopLevel: true, parent: null }, state);
  return foundFeatures;
}

function traverseFeatures(node, context, state) {
  maybeRecordGlobalReference(node, context, state);
  recordFeatureMatches(node, context, state);
  if (node.type === "ChainExpression") return traverseFeatures(node.expression, context, state);
  const scope = getChildScope(node, context);
  const isTopLevel = context.isTopLevel && !FUNCTION_SCOPE_TYPES.has(node.type);
  const childContext = { scope, isTopLevel, parent: node, grandparent: context.parent };
  if (node.type === "SwitchStatement") {
    traverseFeatures(node.discriminant, childContext, state);
    const caseScope = createSwitchScope(node, scope);
    const caseContext = { scope: caseScope, isTopLevel, parent: node };
    return visitArray(node.cases, (branch) => traverseFeatures(branch, caseContext, state));
  }
  visitChildNodes(node, (child) => traverseFeatures(child, childContext, state));
}

function getChildScope(node, context) {
  const { scope, parent } = context;
  if (FUNCTION_SCOPE_TYPES.has(node.type)) {
    const local = createFunctionScope(node, scope);
    recordJSONReviverContext(node, context, local);
    return local;
  }
  if (node.type === "ClassBody") return createClassBodyScope(scope, parent);
  if (node.type === "CatchClause") return createCatchScope(node, scope);
  if (BLOCK_SCOPE_TYPES.has(node.type)) return createBlockScope(node, scope);
  if (LOOP_SCOPE_TYPES.has(node.type)) return createLoopScope(node, scope);
  return scope;
}

function recordFeatureMatches(node, context, state) {
  const candidates = featuresByNodeType[node.type];
  if (!candidates) return;
  const sourceCode = state.sourceCode;
  const matchContext = Object.assign({}, context, { node, sourceCode });
  visitArray(candidates, (feature) => {
    const { name, astInfo } = feature;
    if (!state.remaining.has(name)) return;
    if (!matchesFeature(node, astInfo, matchContext)) return;
    state.foundFeatures[name] = true;
    if (recordFeatureReceiver(feature, matchContext, state)) return;
    state.remaining.delete(name);
  });
}

function recordFeatureReceiver(feature, context, state) {
  if (!state.featureReceivers) return false;
  if (context.node.type !== "CallExpression") return false;
  const { name, astInfo } = feature;
  if (!astInfo.receiver) return false;
  const receivers = state.featureReceivers.get(name) || new Set();
  const callee = unwrapChain(context.node.callee);
  const builtin = getBuiltinReceiver(callee.object, context);
  receivers.add(builtin);
  state.featureReceivers.set(name, receivers);
  return true;
}

function recordJSONReviverContext(node, context, scope) {
  const call = context.parent;
  if (call?.arguments?.[1] !== node) return;
  if (!isNativeJSONParseCall(call, context)) return;
  const binding = getParameterBinding(node.params[2]);
  if (binding?.type !== "Identifier") return;
  scope.reviver = binding.name;
}

function maybeRecordGlobalReference(node, context, state) {
  const member = node.type === "MemberExpression";
  const name = member ? getStaticPropertyName(node) : node.name;
  if (!state.remainingGlobals.has(name)) return;
  if (!isGlobalRead(node, context)) return;
  if (getMemberPath(node, context.scope) !== name) return;

  state.foundFeatures[name] = true;
  state.remainingGlobals.delete(name);
}

function isGlobalRead(node, { parent, grandparent }) {
  if (!parent) return true;
  if (parent.operator === "typeof") return false;
  if (node.type === "Identifier") return isIdentifierReference(node, parent);
  return !isMemberWrite(node, parent, grandparent);
}

function isMemberWrite(node, parent, grandparent) {
  const pattern = parent.type === "ArrayPattern" || parent.type === "RestElement";
  if (pattern) return true;
  if (grandparent?.type === "ObjectPattern") return parent.value === node;
  if (parent.left !== node) return false;
  const binding = parent.type === "AssignmentPattern" || LOOP_SCOPE_TYPES.has(parent.type);
  return binding || isPlainAssignment(parent);
}

module.exports = {
  detectFeaturesFromAST,
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  checkMap,
};
