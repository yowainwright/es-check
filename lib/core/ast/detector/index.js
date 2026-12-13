const { ES_FEATURES, ES_GLOBAL_MIN_VERSION } = require("../../../constants/es");
const {
  FUNCTION_TYPES,
  FUNCTION_SCOPE_TYPES,
  RECEIVER_EXIT_TYPES,
  POSSIBLY_THROWING_TYPES,
} = require("../constants");
const {
  visitArray,
  addPatternNames,
  collectHoistedDeclarations,
  createThisScope,
  getGlobalReferenceName,
  isIdentifierReference,
  getReceiverRootName,
  getStaticReferenceKey,
  isNodeRecord,
  visitChildNodes,
  createChildContext,
  createReceiverBranchContext,
  getChildAssignmentScope,
  cloneScope,
  copyThisReceivers,
  createAssignmentChildContext,
  isDeferredClassField,
  getStaticPropertyKey,
  isAlwaysTrue,
  getReceiverScopeState,
  isOnlyDefaultCase,
} = require("../utils");
const {
  maybeRecordGlobalReference,
  matchesFeature,
  getReceiverType,
  mergeReceiverScopes,
  createFunctionScope,
  recordJSONReviverContext,
  createBlockScope,
  createCatchScope,
  createClassBodyScope,
  addAssignedGlobalName,
  mergeGuardedGlobals,
  collectBranchGuards,
  getGuardBindingScope,
  getMatchingGuardPath,
  isTypeofGuardTarget,
  createLoopScope,
  createSwitchScope,
  createProgramScope,
  collectInstalledPropertyPaths,
  normalizeNodeType,
  buildFeatureIndex,
} = require("./utils");

const featuresByNodeType = buildFeatureIndex(ES_FEATURES);

function detectFeaturesFromAST(ast, sourceCode, featureReceivers, options) {
  const checkGuards = options?.checkGuards === true;
  const state = scanFeatures(ast, sourceCode, featureReceivers, checkGuards);
  if (!checkGuards) return state.foundFeatures;
  const ignored = new Set();
  state.savedGuards.forEach((writes, node) => {
    const reassigned = writes.get(node.id.name) !== node;
    if (reassigned) ignored.add(node);
  });
  if (!ignored.size) return state.foundFeatures;
  return scanFeatures(ast, sourceCode, featureReceivers, true, ignored).foundFeatures;
}

function detectInstalledPropertiesFromAST(ast) {
  const paths = new Set();
  const scope = createProgramScope(ast);
  ast.body.every((node) => collectInstalledPropertyPaths(node, paths, scope));
  return paths;
}

function detectResourceManagementFromAST(ast, features = new Set()) {
  const isDeclaration = ast.type === "VariableDeclaration";
  if (isDeclaration) {
    if (ast.kind === "using") features.add("UsingDeclarations");
    if (ast.kind === "await using") features.add("AwaitUsingDeclarations");
  }
  visitChildNodes(ast, (child) => detectResourceManagementFromAST(child, features));
  return features;
}

function scanFeatures(ast, sourceCode, featureReceivers, checkGuards, ignored) {
  const state = createFeatureState(sourceCode, featureReceivers, checkGuards);
  if (checkGuards) initializeGuards(state, ignored);
  const sloppyScript = checkGuards && ast.sourceType === "script" && !hasStrictDirective(ast.body);
  const scope = createProgramScope(ast, state.references, checkGuards && !sloppyScript);
  const context = {
    scope,
    functionDepth: 0,
    parent: null,
    assignmentScope: scope,
    guardedGlobals: new Set(),
  };
  if (sloppyScript) context.sloppyScript = true;
  traverseFeatures(ast, context, state);
  state.pending?.forEach((findings, binding) => resolveGuardedFindings(findings, binding, state));
  return state;
}

function createFeatureState(sourceCode, featureReceivers, checkGuards) {
  const foundFeatures = Object.create(null);
  const remaining = new Set(Object.keys(ES_FEATURES));
  const remainingGlobals = new Set(Object.keys(ES_GLOBAL_MIN_VERSION));
  remaining.forEach((key) => {
    foundFeatures[key] = false;
  });
  remainingGlobals.forEach((key) => {
    foundFeatures[key] = false;
  });
  const recordMatches = checkGuards ? recordGuardedMatches : recordFeatureMatches;
  const receiverCache = new WeakMap();
  return {
    foundFeatures,
    remaining,
    remainingGlobals,
    receiverCache,
    sourceCode,
    featureReceivers,
    recordMatches,
  };
}

function initializeGuards(state, ignored) {
  state.references = new Map();
  state.guardPaths = new Set();
  state.pending = new Map();
  state.ignoredGuards = ignored;
  if (ignored) return;
  state.writes = new WeakMap();
  state.savedGuards = new Map();
}

function traverseLogicalAssignment(node, context, state, newFunctionDepth) {
  const childContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseFeatures(node.left, childContext, state);
  const kind = getReceiverType(node.left, context);
  const branch = createReceiverBranchContext(
    context,
    node,
    context.guardedGlobals,
    newFunctionDepth,
  );
  traverseFeatures(node.right, branch, state);
  recordReceiverPattern(node.left, node.right, branch);
  const paths = getLogicalAssignmentScopes(node.operator, kind, context.scope, branch.scope);
  mergeReceiverScopes(context.scope, paths);
}

function traverseChildFeatures(node, context, state, newFunctionDepth) {
  recordPossibleReceiverThrow(node, context);
  visitChildNodes(node, (child) => {
    const childContext = createChildContext(
      context,
      node,
      context.guardedGlobals,
      newFunctionDepth,
    );
    childContext.assignmentScope = getChildAssignmentScope(node, child, context);
    traverseFeatures(child, childContext, state);
  });
  recordPossibleReceiverThrow(node, context);
  recordReceiver(node, context);
  if (!RECEIVER_EXIT_TYPES.has(node.type)) return;
  recordReceiverCompletion(context, node.type, node.label?.name, context.scope);
  return false;
}

function traverseFunction(node, context, state, newFunctionDepth) {
  const functionScope = createFunctionScope(node, cloneScope(context.scope));
  if (state.pending) {
    functionScope.guardOwner = context.scope.guardFunctions?.get(node.id?.name);
    if (functionScope.guardOwner?.node !== node) functionScope.guardOwner = null;
  }
  functionScope.isFunction = true;
  functionScope.ownsThis = node.type !== "ArrowFunctionExpression";
  const isMethod = context.parent?.type === "MethodDefinition";
  if (isMethod) copyThisReceivers(functionScope, context.scope);
  const isConstructor = isMethod && context.parent.kind === "constructor";
  if (isConstructor) functionScope.receiverExits = new Set();
  const childContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  Object.assign(childContext, { scope: functionScope, reachable: true });
  const checkDirectives = context.sloppyScript && node.body.type === "BlockStatement";
  if (checkDirectives) {
    childContext.sloppyScript = !hasStrictDirective(node.body.body);
  }
  const strictScope = state.pending && !childContext.sloppyScript;
  if (state.writes) functionScope.guardParameters = new Set(functionScope.names);
  collectHoistedDeclarations(node.body, functionScope.names, strictScope);
  if (state.pending) childContext.guardOwner = functionScope.guardOwner;
  childContext.receiverFlow = createReceiverFlow(functionScope);
  childContext.catchReceiverThrows = false;
  childContext.loopLabels = [];
  recordJSONReviverContext(node, context, functionScope);
  const complexParams = state.pending && node.params.some((param) => param.type !== "Identifier");
  const parameterContext = complexParams
    ? createParameterContext(node, childContext)
    : childContext;
  visitArray(node.params, (param) => traverseFeatures(param, parameterContext, state));
  const continues = traverseFeatures(node.body, childContext, state) !== false;
  recordFunctionReceiverExits(functionScope, childContext.receiverFlow, continues);
  return functionScope;
}

function createParameterContext(node, context) {
  const scope = createFunctionScope(node, context.scope.parent);
  scope.ownsThis = context.scope.ownsThis;
  scope.isFunction = true;
  scope.receiverTypes = context.scope.receiverTypes;
  return Object.assign({}, context, { scope });
}

function traverseProgram(node, context, state, newFunctionDepth) {
  const childContext = createAssignmentChildContext(context, node, newFunctionDepth);
  return traverseStatements(node.body, childContext, state);
}

function hasStrictDirective(statements) {
  for (const statement of statements) {
    if (statement.directive === undefined) return false;
    if (statement.directive === "use strict") return true;
  }
  return false;
}

function traverseBlock(node, context, state, newFunctionDepth) {
  const scope = createBlockScope(node, context.scope, state.references);
  const sloppyBlock = context.sloppyScript && !FUNCTION_SCOPE_TYPES.has(context.parent.type);
  if (sloppyBlock) exposeBlockFunctions(scope, state);
  const childContext = createAssignmentChildContext(context, node, newFunctionDepth);
  childContext.scope = scope;
  return traverseStatements(node.body, childContext, state);
}

function traverseCatch(node, context, state, newFunctionDepth) {
  const scope = createCatchScope(node, context.scope);
  const simpleCatch = context.sloppyScript && node.param?.type === "Identifier";
  if (simpleCatch) scope.simpleCatch = true;
  const childContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  childContext.scope = scope;
  traverseFeatures(node.param, childContext, state);
  return traverseFeatures(node.body, childContext, state);
}

function traverseAssignmentPattern(node, context, state, newFunctionDepth) {
  const branch = traverseReceiverBranch(node.right, node, context, state, new Set());
  mergeReceiverScopes(context.scope, [context.scope, branch.scope]);
  const childContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseFeatures(node.left, childContext, state);
}

function traverseMethod(node, context, state, newFunctionDepth) {
  const childContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  return traverseFeatures(node.value, childContext, state);
}

function traverseClassBody(node, context, state, newFunctionDepth) {
  const classScope = createClassBodyScope(context.scope, context.parent);
  const classContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  classContext.scope = classScope;
  if (context.sloppyScript) classContext.sloppyScript = false;
  const instanceScope = createThisScope(cloneScope(classScope));
  const staticScope = createThisScope(classScope);
  const instanceContext = Object.assign({}, classContext, { scope: instanceScope });
  if (state.pending) instanceContext.guardOwner = null;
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
    state.recordMatches(element, elementContext, state);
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
  const leftContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseFeatures(node.left, leftContext, state);
  const guardedNames = getLogicalRightGuardNames(node, state.pending && context.scope);
  const guardedGlobals = mergeGuardedGlobals(
    context.guardedGlobals,
    guardedNames,
    state.guardPaths,
  );
  const rightContext = createReceiverBranchContext(context, node, guardedGlobals, newFunctionDepth);
  traverseFeatures(node.right, rightContext, state);
  mergeReceiverScopes(context.scope, [context.scope, rightContext.scope]);
}

function traverseConditionalExpression(node, context, state, newFunctionDepth) {
  return traverseIfStatement(node, context, state, newFunctionDepth);
}

function traverseIfStatement(node, context, state, newFunctionDepth) {
  const testContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseFeatures(node.test, testContext, state);
  const scope = state.pending && context.scope;
  const consequentNames = collectBranchGuards(node.test, true, scope);
  const alternateNames = collectBranchGuards(node.test, false, scope);
  const consequent = traverseReceiverBranch(node.consequent, node, context, state, consequentNames);
  const alternate = traverseReceiverBranch(node.alternate, node, context, state, alternateNames);
  const branches = [consequent, alternate];
  const continuing = branches.filter((branch) => branch.continues);
  const incoming = continuing.length > 0 ? continuing : branches;
  mergeReceiverScopes(
    context.scope,
    incoming.map((branch) => branch.scope),
  );
  return continuing.length > 0;
}

function traverseReceiverBranch(node, parent, context, state, guardNames) {
  const guardedGlobals = mergeGuardedGlobals(context.guardedGlobals, guardNames, state.guardPaths);
  const childContext = createReceiverBranchContext(
    context,
    parent,
    guardedGlobals,
    context.functionDepth,
  );
  const continues = traverseFeatures(node, childContext, state) !== false;
  return { scope: childContext.scope, continues };
}

function traverseForStatement(node, context, state, depth) {
  const guards = context.guardedGlobals;
  const loopScope = createLoopScope(node, context.scope);
  const loopContext = createAssignmentChildContext(context, node, depth);
  loopContext.scope = loopScope;
  traverseFeatures(node.init, loopContext, state);
  const childContext = createChildContext(loopContext, node, guards, depth);
  traverseLoopTest(node.test, childContext, state);
  return traverseConditionalLoop(node, childContext, state);
}

function traverseForInOfStatement(node, context, state, newFunctionDepth) {
  const loopScope = createLoopScope(node, context.scope);
  const loopContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  loopContext.scope = loopScope;
  traverseFeatures(node.right, loopContext, state);
  const iteration = createReceiverFlowContext(loopContext, node);
  if (state.writes) recordIterationWrite(node.left, loopScope, state);
  traverseFeatures(node.left, iteration, state);
  recordIterationReceiver(node.left, iteration);
  const continues = traverseFeatures(node.body, iteration, state) !== false;
  const paths = getLoopReceiverPaths(iteration, continues, context.loopLabels);
  const incoming = [loopScope].concat(paths.breaks, paths.iterations);
  return finishReceiverFlow(loopContext, iteration.receiverFlow, incoming);
}

function traverseWhileStatement(node, context, state, newFunctionDepth) {
  const testContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseLoopTest(node.test, testContext, state);
  return traverseConditionalLoop(node, testContext, state);
}

function traverseDoWhileStatement(node, context, state) {
  const iteration = createReceiverFlowContext(context, node);
  iteration.assignmentScope = context.assignmentScope;
  const continues = traverseFeatures(node.body, iteration, state) !== false;
  const paths = getLoopReceiverPaths(iteration, continues, context.loopLabels);
  const tested = traverseLoopUpdate(node, iteration, paths.iterations, state);
  const conditionExits = isAlwaysTrue(node.test) ? [] : tested;
  const incoming = paths.breaks.concat(conditionExits);
  return finishReceiverFlow(context, iteration.receiverFlow, incoming);
}

function traverseConditionalLoop(node, context, state) {
  const iteration = createReceiverFlowContext(context, node);
  const continues = traverseFeatures(node.body, iteration, state) !== false;
  const paths = getLoopReceiverPaths(iteration, continues, context.loopLabels);
  const updated = traverseLoopUpdate(node, iteration, paths.iterations, state);
  const canFinish = Boolean(node.test) && !isAlwaysTrue(node.test);
  const conditionExits = canFinish ? [context.scope].concat(updated) : [];
  const incoming = paths.breaks.concat(conditionExits);
  return finishReceiverFlow(context, iteration.receiverFlow, incoming);
}

function traverseLoopUpdate(node, context, incoming, state) {
  const updateContext = createReceiverBranchContext(
    context,
    context.parent,
    context.guardedGlobals,
    context.functionDepth,
  );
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
  branch.assignmentScope = context.assignmentScope;
  const continues = traverseFeatures(node, branch, state) !== false;
  const exits = Array.from(branch.receiverFlow.exits.values());
  return { scope: branch.scope, continues, exits };
}

function traverseLabeledStatement(node, context, state) {
  const branch = createReceiverFlowContext(context, node);
  branch.loopLabels = (context.loopLabels || []).concat(node.label.name);
  branch.assignmentScope = context.assignmentScope;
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
  const testContext = createChildContext(context, node, context.guardedGlobals, newFunctionDepth);
  traverseFeatures(node.discriminant, testContext, state);
  const scope = createSwitchScope(node, context.scope, state.references);
  if (context.sloppyScript) exposeBlockFunctions(scope, state);
  const switchContext = Object.assign({}, testContext, { scope });
  switchContext.receiverFlow = createReceiverFlow(scope);
  const branches = new Set();
  let fallthrough = null;
  visitArray(node.cases, (switchCase, index) => {
    const branch = traverseSwitchCase(switchCase, node, switchContext, state, fallthrough, context);
    const isExit = branch.continues && index === node.cases.length - 1;
    if (isExit) branches.add(branch.scope);
    fallthrough = branch.continues ? branch.scope : null;
  });
  const hasDefault = node.cases.some((switchCase) => switchCase.test === null);
  if (!hasDefault) branches.add(scope);
  const exits = Array.from(branches);
  const breaks = consumeReceiverExits(switchContext.receiverFlow, "BreakStatement");
  return finishReceiverFlow(
    testContext,
    switchContext.receiverFlow,
    exits.concat(breaks).map((branch) => branch.parent),
  );
}

function traverseSwitchCase(node, parent, context, state, fallthrough, outerContext) {
  const branch = createReceiverBranchContext(
    context,
    parent,
    context.guardedGlobals,
    context.functionDepth,
  );
  if (fallthrough) mergeReceiverScopes(branch.scope, [branch.scope, fallthrough]);
  if (isOnlyDefaultCase(parent, node)) branch.assignmentScope = outerContext.assignmentScope;
  traverseFeatures(node.test, branch, state);
  branch.continues = traverseStatements(node.consequent, branch, state);
  return branch;
}

function traverseStatements(statements, context, state) {
  if (state.pending) {
    visitArray(statements, (statement) => {
      const declaration = statement.declaration || statement;
      if (declaration.type === "VariableDeclaration")
        recordDeclarationGuards(declaration, context.scope, state);
    });
  }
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
  branch.assignmentScope = context.assignmentScope;
  branch.catchReceiverThrows = true;
  const continues = traverseFeatures(node.block, branch, state) !== false;
  const normal = continues ? [cloneScope(branch.scope)] : [];
  const caught = traverseReceiverHandler(node, branch, state);
  const incoming = normal.concat(caught);
  if (node.finalizer) return traverseReceiverFinalizer(node, context, branch, incoming, state);
  return finishReceiverFlow(context, branch.receiverFlow, incoming);
}

function traverseReceiverHandler(node, context, state) {
  if (!node.handler) return [];
  const thrown = consumeReceiverExits(context.receiverFlow, "ThrowStatement");
  const handler = createReceiverBranchContext(
    context,
    node,
    context.guardedGlobals,
    context.functionDepth,
  );
  mergeReceiverScopes(handler.scope, thrown);
  if (thrown.length === 0) handler.reachable = false;
  const continues = traverseFeatures(node.handler, handler, state) !== false;
  const canContinue = continues && thrown.length > 0;
  if (!canContinue) return [];
  return [handler.scope];
}

function traverseReceiverFinalizer(node, context, branch, incoming, state) {
  const flow = branch.receiverFlow;
  const exits = Array.from(flow.exits.values());
  const groups = groupFinalizerReceivers(branch.scope, incoming, exits);
  const receiverState = getFinalizerReceiverState(node, branch, groups, state);
  flow.exits.clear();
  const normal = groups.flatMap((group) =>
    finalizeReceiverPaths(node, branch, group, receiverState),
  );
  return finishReceiverFlow(context, flow, normal);
}

function getFinalizerReceiverState(node, context, groups, state) {
  if (groups.length === 1) return state;
  const analysis = createReceiverFlowContext(context, node);
  analysis.assignmentScope = context.assignmentScope;
  const scopes = groups.map((group) => group.scope);
  mergeReceiverScopes(analysis.scope, scopes);
  const hasFeatures = state.remaining.size > 0 || state.remainingGlobals.size > 0;
  if (hasFeatures) traverseFeatures(node.finalizer, analysis, state);
  return {
    remaining: new Set(),
    remainingGlobals: new Set(),
    foundFeatures: {},
    recordMatches: recordFeatureMatches,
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
  branch.assignmentScope = context.assignmentScope;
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
  state.recordMatches(node, context, state);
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
  if (node.type === "ConditionalExpression") return traverseConditionalExpression;
  if (node.type === "IfStatement") return traverseIfStatement;
  if (node.type === "ForStatement") return traverseForStatement;
  if (node.type === "ForInStatement") return traverseForInOfStatement;
  if (node.type === "ForOfStatement") return traverseForInOfStatement;
  if (node.type === "WhileStatement") return traverseWhileStatement;
  if (node.type === "DoWhileStatement") return traverseDoWhileStatement;
  if (node.type === "SwitchStatement") return traverseSwitchStatement;
  if (node.type === "TryStatement") return traverseTryStatement;
  if (node.type === "LabeledStatement") return traverseLabeledStatement;
  return null;
}

function exposeBlockFunctions(scope, state) {
  scope.guardFunctions?.forEach((binding, name) => {
    const ordinaryFunction = !binding.node.async && !binding.node.generator;
    if (!ordinaryFunction) return;
    binding.exposed = true;
    if (!state.writes) return;
    let outer = getGuardBindingScope(scope.parent, name);
    while (outer?.simpleCatch) outer = getGuardBindingScope(outer.parent, name);
    const isVarScope = outer?.isFunction || outer?.parent === null;
    if (!isVarScope) return;
    if (outer.guardLexicalNames?.has(name)) return;
    recordBindingWrite(name, outer, state, null);
  });
}

function recordGuardedMatches(node, context, state) {
  if (node.type === "Identifier") {
    if (node.name === "eval") recordDirectEval(node, context, state);
    const sites = state.references.get(node.name);
    const isReference = sites && isIdentifierReference(node, context.parent);
    if (isReference) sites.add(context);
  }
  if (state.writes) recordGuardWrite(node, context, state);
  if (node.type === "VariableDeclarator") {
    recordSavedGuard(node, context.parent.kind, context.scope, state);
  }
  recordFeatureMatches(node, context, state, matchesUnguardedFeature);
}

function recordDirectEval(node, context, state) {
  const call = context.parent;
  if (call?.type !== "CallExpression") return;
  const direct = call.callee === node && !call.optional;
  if (!direct) return;
  if (!call.arguments.length) return;
  state.evalScopes ??= new Set();
  state.evalScopes.add(context.scope);
}

function recordFeatureMatches(node, context, state, match = matchesFeature) {
  const candidates = featuresByNodeType[node.type];
  const isTopLevel = context.functionDepth === 0;
  const sourceCode = state.sourceCode;
  const matchContext = Object.assign({}, context, { isTopLevel, sourceCode });
  visitArray(candidates, ({ name, astInfo }) => {
    if (!state.remaining.has(name)) return;
    if (!match(node, astInfo, matchContext, name, state)) return;
    state.foundFeatures[name] = true;
    if (recordFeatureReceiver(node, name, astInfo, context, state)) return;
    state.remaining.delete(name);
  });
}

function resolveFunctionReferences(name, state) {
  const sites = state.references.get(name);
  if (!sites) return;
  state.references.delete(name);
  state.evalScopes?.forEach((scope) => {
    const binding = getGuardBindingScope(scope, name)?.guardFunctions?.get(name);
    if (binding) binding.exposed = true;
  });
  sites.forEach((context) => {
    const scope = getGuardBindingScope(context.scope, name);
    const binding = scope?.guardFunctions?.get(name);
    if (!binding) return;
    const unguarded = context.guardOwner === binding || context.guardedGlobals.size === 0;
    if (unguarded) binding.exposed = true;
    binding.references ??= new Set();
    binding.references.add(context.guardedGlobals);
  });
}

function recordGuardWrite(node, context, state) {
  const namedFunction = node.type === "FunctionDeclaration" && node.id;
  if (namedFunction) recordBindingWrite(node.id.name, context.scope, state, null);
  if (node.type === "AssignmentExpression") recordPatternWrite(node.left, context.scope, state);
  if (node.type === "UpdateExpression") recordPatternWrite(node.argument, context.scope, state);
  const initialized =
    node.type === "VariableDeclarator" && node.init && context.parent.kind !== "const";
  if (initialized) recordPatternWrite(node.id, context.scope, state, node);
}

function recordIterationWrite(left, scope, state) {
  const declaration = left.type === "VariableDeclaration";
  const pattern = declaration ? left.declarations[0].id : left;
  recordPatternWrite(pattern, scope, state);
}

function recordPatternWrite(pattern, scope, state, initializer = null) {
  if (pattern.type === "MemberExpression") return;
  if (pattern.type === "Identifier")
    return recordBindingWrite(pattern.name, scope, state, initializer);
  const names = new Set();
  addPatternNames(pattern, names);
  names.forEach((name) => recordBindingWrite(name, scope, state, initializer));
}

function recordBindingWrite(name, scope, state, initializer) {
  const binding = getGuardBindingScope(scope, name);
  if (!binding) return;
  const writes = getGuardWrites(binding, state);
  const previous = writes.get(name);
  const differentWrite = previous !== undefined && previous !== initializer;
  const changed = differentWrite || binding.guardParameters?.has(name);
  writes.set(name, changed ? null : initializer);
}

function recordDeclarationGuards(declaration, scope, state) {
  visitArray(declaration.declarations, (node) =>
    recordSavedGuard(node, declaration.kind, scope, state),
  );
}

function recordSavedGuard(node, kind, currentScope, state) {
  const initializedName = node.id.type === "Identifier" && node.init;
  if (!initializedName) return;
  if (state.ignoredGuards?.has(node)) return;
  const whenTrue = collectBranchGuards(node.init, true, currentScope);
  const whenFalse =
    kind === "var" ? undefined : collectBranchGuards(node.init, false, currentScope);
  const hasGuard = whenTrue.size || whenFalse?.size;
  if (!hasGuard) return;
  const scope = getGuardBindingScope(currentScope, node.id.name);
  if (!scope) return;
  const mutable = state.writes && kind !== "const";
  if (mutable) {
    const writes = getGuardWrites(scope, state);
    state.savedGuards.set(node, writes);
  }
  scope.guardAliases ??= new Map();
  scope.guardAliases.set(node.id.name, { whenTrue, whenFalse });
}

function getGuardWrites(scope, state) {
  const existing = state.writes.get(scope.names);
  if (existing) return existing;
  const writes = new Map();
  state.writes.set(scope.names, writes);
  return writes;
}

function matchesUnguardedFeature(node, astInfo, context, name, state) {
  if (isTypeofGuardTarget(node, context.parent, name, astInfo)) return false;
  if (!matchesFeature(node, astInfo, context)) return false;
  const path = getMatchingGuardPath(node, name, astInfo, context);
  if (!path) return true;
  if (context.guardedGlobals.has(path)) return false;
  const binding = context.guardOwner;
  const candidate = binding && !binding.exposed;
  if (!candidate) return true;
  const knownReceiver = astInfo.object || getReceiverType(node.callee?.object, context);
  if (!knownReceiver) return true;
  deferFunctionFeature(name, path, node, context, state);
  return false;
}

function deferFunctionFeature(name, path, node, context, state) {
  const binding = context.guardOwner;
  let pending = state.pending.get(binding);
  if (!pending) {
    const featureReceivers = state.featureReceivers && new Map();
    pending = { paths: new Map(), featureReceivers };
    state.pending.set(binding, pending);
  }
  pending.paths.set(name, path);
  recordFeatureReceiver(node, name, ES_FEATURES[name].astInfo, context, pending);
}

function resolveGuardedFindings(pending, binding, state) {
  pending.paths.forEach((path, name) => {
    if (state.guardPaths.has(path)) resolveFunctionReferences(binding.node.id.name, state);
    const eligible = !binding.exposed && state.guardPaths.has(path);
    const guarded = eligible && allReferencesGuarded(binding, path);
    if (guarded) return;
    state.foundFeatures[name] = true;
    mergeFeatureReceivers(name, pending.featureReceivers, state.featureReceivers);
  });
}

function mergeFeatureReceivers(name, source, target) {
  const receivers = source?.get(name);
  if (!receivers) return;
  const combined = target.get(name) || new Set();
  receivers.forEach((receiver) => {
    combined.add(receiver);
  });
  target.set(name, combined);
}

function allReferencesGuarded(binding, path) {
  if (!binding.references) return false;
  for (const guards of binding.references) {
    if (!guards.has(path)) return false;
  }
  return true;
}

function recordFeatureReceiver(node, name, astInfo, context, state) {
  if (!state.featureReceivers) return false;
  if (node.type !== "CallExpression") return false;
  const isInstanceMethod = !astInfo.object && Boolean(astInfo.property);
  if (!isInstanceMethod) return false;
  const receivers = state.featureReceivers.get(name) || new Set();
  const kind = getReceiverType(node.callee?.object, context);
  visitArray([].concat(kind), (receiver) => {
    receivers.add(receiver);
  });
  state.featureReceivers.set(name, receivers);
  return true;
}

function isLogicalAssignment(node) {
  const isAssignment = node.type === "AssignmentExpression";
  const isLogical = ["&&=", "||=", "??="].includes(node.operator);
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

function recordTopLevelAssignment(node, context) {
  const isAssignment = node.type === "AssignmentExpression";
  if (!isAssignment) return;
  if (!context.assignmentScope) return;

  addAssignedGlobalName(node, context.assignmentScope.names);
}

function getLogicalRightGuardNames(node, scope) {
  if (node.operator === "??") return new Set();
  return collectBranchGuards(node.left, node.operator === "&&", scope);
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

function recordReceiverPattern(node, value, context) {
  const key = getStaticReferenceKey(node);
  if (key) {
    recordReceiverValue(key, value, context);
    return;
  }
  if (node?.type === "MemberExpression") {
    clearDynamicReceiverDescendants(node.object, context);
    return;
  }
  if (node?.type === "RestElement") recordReceiverPattern(node.argument, null, context);
  if (node?.type === "AssignmentPattern") recordReceiverPattern(node.left, null, context);
  if (node?.type === "ArrayPattern") {
    visitArray(node.elements, (element) => recordReceiverPattern(element, null, context));
  }
  if (node?.type === "ObjectPattern") {
    visitArray(node.properties, (property) => {
      const target = property.type === "RestElement" ? property.argument : property.value;
      recordReceiverPattern(target, null, context);
    });
  }
}

function recordReceiverValue(key, value, context) {
  const scope = getReceiverTrackingScope(key, context);
  const kind = getReceiverType(value, context);
  if (kind) {
    markReceiver(scope, key, kind);
    return;
  }
  clearReceiver(scope, key);
}

function markReceiver(scope, key, kind) {
  clearReceiverDescendants(scope, key);
  scope.receiverTypes.set(key, kind);
}

function clearReceiver(scope, key) {
  clearReceiverDescendants(scope, key);
  scope.receiverTypes.delete(key);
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

function clearReceiverDescendants(scope, key) {
  const prefix = `${key}.`;
  scope.receiverTypes.forEach((_kind, receiver) => {
    if (receiver.startsWith(prefix)) scope.receiverTypes.delete(receiver);
  });
}

function createReceiverFlowContext(context, node) {
  const branch = createReceiverBranchContext(
    context,
    node,
    context.guardedGlobals,
    context.functionDepth,
  );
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

module.exports = {
  normalizeNodeType,
  buildFeatureIndex,
  matchesFeature,
  detectFeaturesFromAST,
  detectInstalledPropertiesFromAST,
  detectResourceManagementFromAST,
  getGlobalReferenceName,
  isIdentifierReference,
};
