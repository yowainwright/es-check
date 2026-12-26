const { ES_FEATURES, ES_GLOBAL_MIN_VERSION } = require("../constants");
const {
  FUNCTION_SCOPE_TYPES,
  FUNCTION_TYPES,
  GLOBAL_BUILTIN_NAMES,
  RECEIVER_EXIT_TYPES,
  LOGICAL_ASSIGNMENT_OPERATORS,
  TRANSPARENT_ASSIGNMENT_TYPES,
  POSSIBLY_THROWING_TYPES,
} = require("../constants/ast");
const {
  createProgramScope,
  createFunctionScope,
  createCatchScope,
  createClassBodyScope,
  createLoopScope,
  createSwitchScope,
  createBlockScope,
  createThisScope,
  isIdentifierReference,
  isDeclared,
  getStaticReferenceKey,
  getStaticPropertyKey,
  getParameterBinding,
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
} = require("../detector/utils");
const {
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  isNativeJSONParseCall,
  checkMap,
  isTypeofGuardTarget,
  isGuardedFeature,
  getAssignedReceiverType,
  getReceiverType,
} = require("./utils");

const featuresByNodeType = buildFeatureIndex(ES_FEATURES);

function detectFeaturesFromAST(ast, sourceCode, featureReceivers, nodeFeatures) {
  const foundFeatures = Object.create(null);
  const remaining = new Set(Object.keys(ES_FEATURES));
  const remainingGlobals = new Set(Object.keys(ES_GLOBAL_MIN_VERSION));
  for (const key of remaining) foundFeatures[key] = false;
  for (const key of remainingGlobals) foundFeatures[key] = false;
  const scope = createProgramScope(ast);
  traverseFeatures(
    ast,
    {
      scope,
      functionDepth: 0,
      parent: null,
      assignmentScope: scope,
      guardedGlobals: new Set(),
    },
    {
      foundFeatures,
      remaining,
      remainingGlobals,
      receiverCache: new WeakMap(),
      sourceCode,
      featureReceivers,
      nodeFeatures,
    },
  );

  return foundFeatures;
}

function traverseLogicalAssignment(node, context, state, newFunctionDepth) {
  const childContext = createChildContext(context, node, newFunctionDepth);
  traverseFeatures(node.left, childContext, state);
  const kind = getReceiverType(node.left, context);
  const branch = createReceiverBranchContext(context, node, newFunctionDepth);
  traverseFeatures(node.right, branch, state);
  recordReceiverPattern(node.left, node.right, branch);
  const paths = getLogicalAssignmentScopes(node.operator, kind, context.scope, branch.scope);
  mergeReceiverScopes(context.scope, paths);
}

function traverseChildFeatures(node, context, state, newFunctionDepth) {
  recordPossibleReceiverThrow(node, context);
  const transparent = TRANSPARENT_ASSIGNMENT_TYPES.has(node.type);
  const createContext = transparent ? createAssignmentChildContext : createChildContext;
  visitFeatureChildren(node, (child) => {
    const childContext = createContext(context, node, newFunctionDepth);
    const declaresBinding = node.type === "VariableDeclarator" && child === node.id;
    if (declaresBinding) childContext.bindingContext = context;
    if (child === node.key) childContext.bindingContext = null;
    traverseFeatures(child, childContext, state);
    recordPatternChild(node, child, context);
  });
  recordPossibleReceiverThrow(node, context);
  recordReceiver(node, context);
  if (!RECEIVER_EXIT_TYPES.has(node.type)) return;
  recordReceiverCompletion(context, node.type, node.label?.name, context.scope);
  return false;
}

function visitFeatureChildren(node, visit) {
  const pattern = node.id || node.left;
  const destructures = pattern?.type === "ArrayPattern" || pattern?.type === "ObjectPattern";
  if (!destructures) return visitChildNodes(node, visit);
  const source = node.init || node.right;
  if (source) visit(source);
  visit(pattern);
}

function traverseFunction(node, context, state, newFunctionDepth) {
  const functionScope = createFunctionScope(node, cloneScope(context.scope));
  functionScope.isFunction = true;
  functionScope.ownsThis = node.type !== "ArrowFunctionExpression";
  const isMethod = context.parent?.type === "MethodDefinition";
  if (isMethod) copyThisReceivers(functionScope, context.scope);
  const isConstructor = isMethod && context.parent.kind === "constructor";
  if (isConstructor) functionScope.receiverExits = new Set();
  const childContext = createChildContext(context, node, newFunctionDepth);
  Object.assign(childContext, { scope: functionScope, reachable: true });
  childContext.receiverFlow = createReceiverFlow(functionScope);
  childContext.catchReceiverThrows = false;
  childContext.loopLabels = [];
  recordJSONReviverContext(node, context, functionScope);
  visitArray(node.params, (param) => traverseFeatures(param, childContext, state));
  const continues = traverseFeatures(node.body, childContext, state) !== false;
  recordFunctionReceiverExits(functionScope, childContext.receiverFlow, continues);
  return functionScope;
}

function traverseProgram(node, context, state, newFunctionDepth) {
  const childContext = createAssignmentChildContext(context, node, newFunctionDepth);
  return traverseStatements(node.body, childContext, state);
}

function traverseBlock(node, context, state, newFunctionDepth) {
  const scope = createBlockScope(node, context.scope);
  const childContext = createAssignmentChildContext(context, node, newFunctionDepth);
  childContext.scope = scope;
  return traverseStatements(node.body, childContext, state);
}

function traverseCatch(node, context, state, newFunctionDepth) {
  const scope = createCatchScope(node, context.scope);
  const childContext = createChildContext(context, node, newFunctionDepth);
  childContext.scope = scope;
  traverseFeatures(node.param, childContext, state);
  return traverseFeatures(node.body, childContext, state);
}

function traverseAssignmentPattern(node, context, state, newFunctionDepth) {
  const childContext = createChildContext(context, node, newFunctionDepth);
  const defaultContext = Object.assign({}, childContext, { bindingContext: null });
  const branch = traverseReceiverBranch(node.right, defaultContext, state, new Set());
  mergeReceiverScopes(context.scope, [context.scope, branch.scope]);
  traverseFeatures(node.left, childContext, state);
}

function traverseMethod(node, context, state, newFunctionDepth) {
  const childContext = createChildContext(context, node, newFunctionDepth);
  return traverseFeatures(node.value, childContext, state);
}

function traverseClassBody(node, context, state, newFunctionDepth) {
  const classScope = createClassBodyScope(context.scope, context.parent);
  const classContext = createChildContext(context, node, newFunctionDepth);
  classContext.scope = classScope;
  const instanceScope = createThisScope(cloneScope(classScope));
  const staticScope = createThisScope(classScope);
  const instanceContext = Object.assign({}, classContext, { scope: instanceScope });
  const staticContext = Object.assign({}, classContext, { scope: staticScope });
  visitArray(node.body, (element) => {
    if (element.computed) traverseFeatures(element.key, classContext, state);
  });
  traverseClassInitializers(node, instanceContext, staticContext, state);
  traverseClassConstructor(node, instanceContext, state);
  traverseClassMethods(node, instanceContext, staticContext, state);
}

function traverseClassMethods(node, instanceContext, staticContext, state) {
  visitArray(node.body, (element) => {
    if (element.kind === "constructor") return;
    const isMethod = element.type === "MethodDefinition";
    const methodContext = element.static ? staticContext : instanceContext;
    const isDeferred = isDeferredClassField(element);
    if (isDeferred) {
      const fieldContext = Object.assign({}, methodContext, { parent: element });
      traverseFeatures(element.value, fieldContext, state);
      return;
    }
    if (!isMethod) return;
    traverseFeatures(element, methodContext, state);
  });
}

function traverseClassInitializers(node, instanceContext, staticContext, state) {
  visitArray(node.body, (element) => {
    const elementContext = element.static ? staticContext : instanceContext;
    if (element.type === "StaticBlock") {
      traverseFeatures(element, staticContext, state);
      return;
    }
    if (element.type !== "PropertyDefinition") return;
    recordFeatureMatches(element, elementContext, state);
    const valueContext = Object.assign({}, elementContext, { parent: element });
    if (!isDeferredClassField(element)) traverseFeatures(element.value, valueContext, state);
    recordClassFieldReceiver(element, valueContext);
  });
}

function traverseClassConstructor(node, context, state) {
  const constructor = node.body.find((element) => element.kind === "constructor");
  if (!constructor) return;
  const scope = traverseFeatures(constructor, context, state);
  const exits = Array.from(scope.receiverExits);
  mergeReceiverScopes(scope, exits);
  copyThisReceivers(context.scope, scope);
}

function traverseGuardedLogicalExpression(node, context, state, newFunctionDepth) {
  const child = createChildContext(context, node, newFunctionDepth);
  traverseFeatures(node.left, child, state);
  const guards = getLogicalRightGuardNames(node, context.scope);
  const right = traverseReceiverBranch(node.right, child, state, guards);
  mergeReceiverScopes(context.scope, [context.scope, right.scope]);
}

function traverseIfStatement(node, context, state, newFunctionDepth) {
  const testContext = createChildContext(context, node, newFunctionDepth);
  traverseFeatures(node.test, testContext, state);
  const consequentNames = getTypeofGuardNames(node.test, true, context.scope);
  const alternateNames = getTypeofGuardNames(node.test, false, context.scope);
  const consequent = traverseReceiverBranch(node.consequent, testContext, state, consequentNames);
  const alternate = traverseReceiverBranch(node.alternate, testContext, state, alternateNames);
  const branches = [consequent, alternate];
  const continuing = branches.filter((branch) => branch.continues);
  const incoming = continuing.length > 0 ? continuing : branches;
  mergeReceiverScopes(
    context.scope,
    incoming.map((branch) => branch.scope),
  );
  return continuing.length > 0;
}

function traverseReceiverBranch(node, context, state, guardNames) {
  const child = createReceiverBranchContext(context);
  child.guardedGlobals = mergeGuardedGlobals(context.guardedGlobals, guardNames);
  const continues = traverseFeatures(node, child, state) !== false;
  return { scope: child.scope, continues };
}

function traverseForStatement(node, context, state, depth) {
  const loopScope = createLoopScope(node, context.scope);
  const loopContext = createAssignmentChildContext(context, node, depth);
  loopContext.scope = loopScope;
  traverseFeatures(node.init, loopContext, state);
  const childContext = createChildContext(loopContext, node, depth);
  traverseLoopTest(node.test, childContext, state);
  return traverseConditionalLoop(node, childContext, state);
}

function traverseForInOfStatement(node, context, state, newFunctionDepth) {
  const loopScope = createLoopScope(node, context.scope);
  const loopContext = createChildContext(context, node, newFunctionDepth);
  loopContext.scope = loopScope;
  traverseFeatures(node.right, loopContext, state);
  const iteration = createReceiverFlowContext(loopContext, node);
  traverseFeatures(node.left, iteration, state);
  recordIterationReceiver(node.left, iteration);
  const continues = traverseFeatures(node.body, iteration, state) !== false;
  const paths = getLoopReceiverPaths(iteration, continues, context.loopLabels);
  const incoming = [loopScope].concat(paths.breaks, paths.iterations);
  return finishReceiverFlow(loopContext, iteration.receiverFlow, incoming);
}

function traverseWhileStatement(node, context, state, newFunctionDepth) {
  const testContext = createChildContext(context, node, newFunctionDepth);
  traverseLoopTest(node.test, testContext, state);
  return traverseConditionalLoop(node, testContext, state);
}

function traverseConditionalLoop(node, context, state) {
  const iteration = createReceiverFlowContext(context, node);
  const continues = traverseFeatures(node.body, iteration, state) !== false;
  const paths = getLoopReceiverPaths(iteration, continues, context.loopLabels);
  const updated = traverseLoopUpdate(node, iteration, paths.iterations, state);
  const canFinish = Boolean(node.test) && !isBooleanLiteral(node.test, true);
  const runsFirst = node.type === "DoWhileStatement";
  const exits = runsFirst ? updated : [context.scope].concat(updated);
  const conditionExits = canFinish ? exits : [];
  const incoming = paths.breaks.concat(conditionExits);
  return finishReceiverFlow(context, iteration.receiverFlow, incoming);
}

function traverseLoopUpdate(node, context, incoming, state) {
  const updateContext = createReceiverBranchContext(context);
  mergeReceiverScopes(updateContext.scope, incoming);
  if (incoming.length === 0) updateContext.reachable = false;
  traverseFeatures(node.update, updateContext, state);
  traverseLoopTest(node.test, updateContext, state);
  if (incoming.length === 0) return [];
  return [updateContext.scope];
}

function traverseLoopTest(node, context, state) {
  if (!node) return;
  const cache = getReceiverCache(node, state);
  const key = getLoopTestKey(context, state);
  let result = cache.get(key);
  if (!result) {
    result = analyzeLoopTest(node, context, state);
    cache.set(key, result);
  }
  const restored = restoreFinalizerResult(context.scope, result);
  forwardFinalizerExits(context, restored);
}

function analyzeLoopTest(node, context, state) {
  const branch = createReceiverFlowContext(context, context.parent);
  const continues = traverseFeatures(node, branch, state) !== false;
  const exits = Array.from(branch.receiverFlow.exits.values());
  return { scope: branch.scope, continues, exits };
}

function traverseLabeledStatement(node, context, state) {
  const branch = createReceiverFlowContext(context, node);
  branch.loopLabels = (context.loopLabels || []).concat(node.label.name);
  const continues = traverseFeatures(node.body, branch, state) !== false;
  const breaks = consumeReceiverExits(
    branch.receiverFlow,
    "BreakStatement",
    [node.label.name],
    false,
  );
  const normal = continues ? [branch.scope] : [];
  return finishReceiverFlow(context, branch.receiverFlow, normal.concat(breaks));
}

function traverseSwitchStatement(node, context, state, newFunctionDepth) {
  const testContext = createChildContext(context, node, newFunctionDepth);
  traverseFeatures(node.discriminant, testContext, state);
  const scope = createSwitchScope(node, context.scope);
  const switchContext = Object.assign({}, testContext, { scope });
  switchContext.receiverFlow = createReceiverFlow(scope);
  let hasDefault = false;
  let fallthrough = null;
  visitArray(node.cases, (switchCase) => {
    if (switchCase.test === null) hasDefault = true;
    const branch = createReceiverBranchContext(switchContext);
    if (fallthrough) mergeReceiverScopes(branch.scope, [branch.scope, fallthrough]);
    const onlyDefault = hasDefault && node.cases.length === 1;
    if (onlyDefault) branch.assignmentScope = context.assignmentScope;
    traverseFeatures(switchCase.test, branch, state);
    const continues = traverseStatements(switchCase.consequent, branch, state);
    fallthrough = continues ? branch.scope : null;
  });
  const unmatched = hasDefault ? null : scope;
  const exits = [fallthrough, unmatched].filter(Boolean);
  const breaks = consumeReceiverExits(switchContext.receiverFlow, "BreakStatement");
  return finishReceiverFlow(
    testContext,
    switchContext.receiverFlow,
    exits.concat(breaks).map((branch) => branch.parent),
  );
}

function traverseStatements(statements, context, state) {
  let childContext = context;
  let continues = true;
  visitArray(statements, (statement) => {
    const result = traverseFeatures(statement, childContext, state);
    if (result !== false) return;
    continues = false;
    const scope = cloneScope(childContext.scope);
    childContext = Object.assign({}, childContext, { scope, reachable: false });
  });
  return continues;
}

function traverseTryStatement(node, context, state) {
  const branch = createReceiverFlowContext(context, node);
  branch.catchReceiverThrows = true;
  const continues = traverseFeatures(node.block, branch, state) !== false;
  const normal = continues ? [cloneScope(branch.scope)] : [];
  const caught = traverseReceiverHandler(node, branch, state);
  const incoming = normal.concat(caught);
  const normalExits = node.finalizer
    ? traverseReceiverFinalizer(node, branch, incoming, state)
    : incoming;
  return finishReceiverFlow(context, branch.receiverFlow, normalExits);
}

function traverseReceiverHandler(node, context, state) {
  if (!node.handler) return [];
  const thrown = consumeReceiverExits(context.receiverFlow, "ThrowStatement");
  const handler = createReceiverBranchContext(context, node);
  mergeReceiverScopes(handler.scope, thrown);
  if (thrown.length === 0) handler.reachable = false;
  const continues = traverseFeatures(node.handler, handler, state) !== false;
  const canContinue = continues && thrown.length > 0;
  if (!canContinue) return [];
  return [handler.scope];
}

function traverseReceiverFinalizer(node, branch, incoming, state) {
  const flow = branch.receiverFlow;
  const exits = Array.from(flow.exits.values());
  const groups = groupFinalizerReceivers(branch.scope, incoming, exits);
  const receiverState = getFinalizerReceiverState(node, branch, groups, state);
  flow.exits.clear();
  return groups.flatMap((group) => finalizeReceiverPaths(node, branch, group, receiverState));
}

function getFinalizerReceiverState(node, context, groups, state) {
  if (groups.length === 1) return state;
  const analysis = createReceiverFlowContext(context, node);
  const scopes = groups.map((group) => group.scope);
  mergeReceiverScopes(analysis.scope, scopes);
  const hasFeatures = state.remaining.size > 0 || state.remainingGlobals.size > 0;
  if (hasFeatures) traverseFeatures(node.finalizer, analysis, state);
  return {
    remaining: new Set(),
    remainingGlobals: new Set(),
    foundFeatures: {},
    receiverCache: state.receiverCache,
  };
}

function finalizeReceiverPaths(node, context, group, state) {
  const result = traverseFinalizerGroup(node, context, group, state);
  forwardFinalizerExits(context, result);
  if (!result.continues) return [];
  let normal = false;
  group.completions.forEach(({ type, label }) => {
    if (type) recordReceiverCompletion(context, type, label, result.scope);
    else normal = true;
  });
  return normal ? [result.scope] : [];
}

function traverseFinalizerGroup(node, context, group, state) {
  const branch = createReceiverFlowContext(context, node);
  mergeReceiverScopes(branch.scope, [group.scope]);
  const cache = getFinalizerCache(node.finalizer, state);
  const key = JSON.stringify(getReceiverScopeState(branch.scope));
  const cached = cache?.get(key);
  if (cached) return restoreFinalizerResult(branch.scope, cached);
  const continues = traverseFeatures(node.finalizer, branch, state) !== false;
  const exits = Array.from(branch.receiverFlow.exits.values());
  const result = { scope: branch.scope, continues, exits };
  if (cache) cache.set(key, result);
  return result;
}

function traverseFeatures(node, context, state) {
  if (!isNodeRecord(node)) return;
  recordTopLevelAssignment(node, context);
  maybeRecordGlobalReference(node, context, state);
  recordFeatureMatches(node, context, state);
  const isFunction = FUNCTION_TYPES.has(node.type);
  const newFunctionDepth = isFunction ? context.functionDepth + 1 : context.functionDepth;
  const traversal = getScopedTraversal(node) || getFlowTraversal(node) || traverseChildFeatures;
  return traversal(node, context, state, newFunctionDepth);
}

function getScopedTraversal(node) {
  if (FUNCTION_SCOPE_TYPES.has(node.type)) return traverseFunction;
  if (node.type === "BlockStatement") return traverseBlock;
  if (node.type === "StaticBlock") return traverseBlock;
  if (node.type === "CatchClause") return traverseCatch;
  if (node.type === "ClassBody") return traverseClassBody;
  if (node.type === "MethodDefinition") return traverseMethod;
  if (node.type === "Program") return traverseProgram;
  return null;
}

function getFlowTraversal(node) {
  if (isLogicalAssignment(node)) return traverseLogicalAssignment;
  if (node.type === "AssignmentPattern") return traverseAssignmentPattern;
  if (node.type === "LogicalExpression") return traverseGuardedLogicalExpression;
  if (node.type === "ConditionalExpression") return traverseIfStatement;
  if (node.type === "IfStatement") return traverseIfStatement;
  if (node.type === "SwitchStatement") return traverseSwitchStatement;
  if (node.type === "TryStatement") return traverseTryStatement;
  return getLoopTraversal(node);
}

function getLoopTraversal(node) {
  if (node.type === "ForStatement") return traverseForStatement;
  if (node.type === "ForInStatement") return traverseForInOfStatement;
  if (node.type === "ForOfStatement") return traverseForInOfStatement;
  if (node.type === "WhileStatement") return traverseWhileStatement;
  if (node.type === "DoWhileStatement") return traverseConditionalLoop;
  if (node.type === "LabeledStatement") return traverseLabeledStatement;
  return null;
}

function recordFeatureMatches(node, context, state) {
  const candidates = featuresByNodeType[node.type];
  if (!candidates) return;
  const isTopLevel = context.functionDepth === 0;
  const sourceCode = state.sourceCode;
  const matchContext = Object.assign({}, context, { node, isTopLevel, sourceCode });
  visitArray(candidates, (feature) => {
    const { name, astInfo } = feature;
    if (!state.remaining.has(name)) return;
    if (isTypeofGuardTarget(feature, matchContext)) return;
    if (!matchesFeature(node, astInfo, matchContext)) return;
    const recordForNode = state.nodeFeatures && !GLOBAL_BUILTIN_NAMES.has(astInfo.name);
    if (recordForNode) {
      state.nodeFeatures.names.add(name);
      recordFeatureReceiver(feature, matchContext, state.nodeFeatures);
    }
    if (isGuardedFeature(feature, matchContext)) return;
    state.foundFeatures[name] = true;
    if (recordFeatureReceiver(feature, matchContext, state)) return;
    state.remaining.delete(name);
  });
}

function recordFeatureReceiver(feature, context, state) {
  if (!state.featureReceivers) return false;
  if (context.node.type !== "CallExpression") return false;
  const { name, astInfo } = feature;
  const isInstanceMethod = !astInfo.object && Boolean(astInfo.property);
  if (!isInstanceMethod) return false;
  const receivers = state.featureReceivers.get(name) || new Set();
  const method = `.prototype.${astInfo.property}`;
  const localOnly = Array.from(context.guardedGlobals).some((path) => path.endsWith(method));
  const kind = astInfo.requireArrayLikeCall
    ? "array"
    : getReceiverType(context.node.callee?.object, { scope: context.scope, localOnly });
  visitArray([].concat(kind), (receiver) => {
    receivers.add(receiver);
  });
  state.featureReceivers.set(name, receivers);
  return true;
}

function isLogicalAssignment(node) {
  const isAssignment = node.type === "AssignmentExpression";
  const isLogical = LOGICAL_ASSIGNMENT_OPERATORS.has(node.operator);
  return isAssignment && isLogical;
}

function getLogicalAssignmentScopes(operator, kind, before, assigned) {
  if (!kind) return [before, assigned];
  if (operator === "??=") return [before];
  if (kind === "string") return [before, assigned];
  const isEmpty = kind === "emptyString";
  const writesTruthy = operator === "&&=" && !isEmpty;
  const writesFalsy = operator === "||=" && isEmpty;
  const writes = writesTruthy || writesFalsy;
  if (writes) return [assigned];
  return [before];
}

function recordPossibleReceiverThrow(node, context) {
  if (!context.catchReceiverThrows) return;
  const isReference = node.type === "Identifier" && isIdentifierReference(node, context.parent);
  const canThrow = isReference || POSSIBLY_THROWING_TYPES.has(node.type);
  if (!canThrow) return;
  recordReceiverCompletion(context, "ThrowStatement", null, context.scope);
}

function recordFunctionReceiverExits(scope, flow, continues) {
  if (!scope.receiverExits) return;
  flow.exits.forEach((exit) => {
    if (exit.type === "ReturnStatement") scope.receiverExits.add(exit.scope);
  });
  if (continues) scope.receiverExits.add(cloneScope(scope));
}

function recordClassFieldReceiver(node, context) {
  const propertyName = getStaticPropertyKey(node, node.key);
  if (!propertyName) return;
  const key = `this.${propertyName}`;
  recordReceiverValue(key, node.value, context);
}

function recordReceiver(node, context) {
  if (node.type === "VariableDeclarator") {
    if (node.init) recordReceiverPattern(node.id, node.init, context);
    return;
  }
  if (node.type === "AssignmentExpression") {
    const value = node.operator === "=" ? node.right : null;
    recordReceiverPattern(node.left, value, context);
    return;
  }
  if (node.type === "UpdateExpression") recordReceiverPattern(node.argument, null, context);
  const isDelete = node.type === "UnaryExpression" && node.operator === "delete";
  if (isDelete) recordReceiverPattern(node.argument, null, context);
}

function recordPatternChild(node, child, context) {
  if (node.type === "ArrayPattern") return recordReceiverPattern(child, null, context);
  if (node.type === "ObjectPattern") return recordReceiverPattern(child.value, null, context);
  if (node.type !== "RestElement") return;
  const value = context.parent?.type === "ObjectPattern" ? null : node;
  recordReceiverPattern(child, value, context.bindingContext || context);
}

function recordIterationReceiver(node, context) {
  if (node.type !== "VariableDeclaration") {
    recordReceiverPattern(node, null, context);
    return;
  }
  visitArray(node.declarations, (declaration) => {
    recordReceiverPattern(declaration.id, null, context);
  });
}

function recordReceiverPattern(pattern, value, context) {
  const node = getParameterBinding(pattern);
  if (!node) return;
  const key = getStaticReferenceKey(node);
  if (key) return recordReceiverValue(key, value, context);
  if (node.type === "MemberExpression") {
    return clearDynamicReceiverDescendants(node.object, context);
  }
}

function recordReceiverValue(key, value, context) {
  const scope = getReceiverTrackingScope(key, context);
  const kind = getAssignedReceiverType(value, context);
  clearReceiverDescendants(scope, key);
  if (kind) scope.receiverTypes.set(key, kind);
  else scope.receiverTypes.delete(key);
}

function clearDynamicReceiverDescendants(node, context) {
  const key = getStaticReferenceKey(node);
  if (key) {
    const scope = getReceiverTrackingScope(key, context);
    clearReceiverDescendants(scope, key);
    return;
  }
  if (node?.type === "MemberExpression") clearDynamicReceiverDescendants(node.object, context);
}

function clearReceiverDescendants(scope, key) {
  const prefix = `${key}.`;
  scope.receiverTypes.forEach((_kind, receiver) => {
    if (receiver.startsWith(prefix)) scope.receiverTypes.delete(receiver);
  });
}

function getLoopTestKey(context, state) {
  const scope = getReceiverScopeState(context.scope);
  const guards = Array.from(context.guardedGlobals).sort();
  const hasFeatures = state.remaining.size > 0 || state.remainingGlobals.size > 0;
  const isReachable = context.reachable !== false;
  const catchesThrows = Boolean(context.catchReceiverThrows);
  const tracksAssignments = Boolean(context.assignmentScope);
  return JSON.stringify([
    scope,
    guards,
    hasFeatures,
    isReachable,
    catchesThrows,
    tracksAssignments,
  ]);
}

function groupFinalizerReceivers(scope, incoming, exits) {
  const normal = cloneScope(scope);
  mergeReceiverScopes(normal, incoming);
  const paths =
    incoming.length > 0 ? [{ scope: normal, type: null, label: null }].concat(exits) : exits;
  const groups = new Map();
  paths.forEach((path) => {
    const key = JSON.stringify(getReceiverScopeState(path.scope));
    const existing = groups.get(key);
    if (existing) {
      existing.completions.add(path);
      return;
    }
    const completions = new Set([path]);
    groups.set(key, { scope: path.scope, completions });
  });
  return Array.from(groups.values());
}

function getFinalizerCache(node, state) {
  const hasFeatures = state.remaining.size > 0 || state.remainingGlobals.size > 0;
  if (hasFeatures) return null;
  return getReceiverCache(node, state);
}

function getReceiverCache(node, state) {
  if (!state.receiverCache.has(node)) state.receiverCache.set(node, new Map());
  return state.receiverCache.get(node);
}

function restoreFinalizerResult(scope, cached) {
  mergeReceiverScopes(scope, [cached.scope]);
  const exits = cached.exits.map((exit) => {
    const snapshot = cloneScope(scope);
    mergeReceiverScopes(snapshot, [exit.scope]);
    return Object.assign({}, exit, { scope: snapshot });
  });
  return { scope, continues: cached.continues, exits };
}

function forwardFinalizerExits(context, result) {
  result.exits.forEach(({ type, label, scope }) => {
    recordReceiverCompletion(context, type, label, scope);
  });
}

function recordJSONReviverContext(node, context, scope) {
  const call = context.parent;
  if (call?.arguments?.[1] !== node) return;
  if (!isNativeJSONParseCall(call, context)) return;
  const binding = getParameterBinding(node.params[2]);
  if (binding?.type !== "Identifier") return;
  scope.receiverTypes.set(binding.name, "jsonContext");
}

function maybeRecordGlobalReference(node, context, state) {
  const name = node.name;
  if (node.type !== "Identifier") return;
  if (!state.remainingGlobals.has(name)) return;
  if (!isGlobalReference(node, context)) return;
  state.nodeFeatures?.names.add(name);
  if (context.guardedGlobals.has(name)) return;

  state.foundFeatures[name] = true;
  state.remainingGlobals.delete(name);
}

function isGlobalReference(node, { parent, scope }) {
  if (parent?.operator === "typeof") return false;
  if (!isIdentifierReference(node, parent)) return false;
  return !isDeclared(scope, node.name);
}

function isDeferredClassField(node) {
  const isField = node.type === "PropertyDefinition";
  return isField && FUNCTION_SCOPE_TYPES.has(node.value?.type);
}

module.exports = {
  detectFeaturesFromAST,
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  checkMap,
};
