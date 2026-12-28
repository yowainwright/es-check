const {
  ES_FEATURES,
  ES_GLOBAL_MIN_VERSION,
  FEATURE_BROWSER_SUPPORT,
  FEATURE_CORE_JS_MODULES,
  CORE_JS_ENTRY_MODULES,
  POLYFILLABLE_FEATURES,
} = require("../constants");
const {
  FUNCTION_SCOPE_TYPES,
  OBJECT_DEFINE_PROPERTY,
  DESCRIPTOR_FLAGS,
  MAP_CONSTRUCTORS,
  TYPED_ARRAY_BUILTINS,
} = require("../constants/ast");
const {
  createProgramScope,
  createBlockScope,
  getMemberPath,
  getPropertyPath,
  getPropertyName,
  getStaticStringValue,
  isCommonJSHeader,
  isPlainAssignment,
  isUnaryNot,
  isStringLiteral,
  visitChildNodes,
} = require("./utils");
const {
  detectFeaturesFromAST,
  buildFeatureIndex,
  matchesFeature,
  normalizeNodeType,
  checkMap,
} = require("../features");

function detectFeatures(code, ecmaVersion, ignoreList = new Set(), options = {}) {
  const { ast, ignorePolyfillable, nodeTarget } = options;
  if (!ast) {
    const error = new Error("AST is required for feature detection");
    error.type = "ES-Check";
    throw error;
  }

  const { foundFeatures, found } = collectFeatures(code, options);
  const required = filterPolyfillableFeatures(found, ignorePolyfillable);
  const browserDetails = {};
  const runtime = getTargets(options);
  const ignoresPrivateFields = ignoreList.has("PrivateClassFields");
  const unsupportedFeatures = required.filter((name) => {
    const publicField = name === "PublicClassFields" || name === "PublicStaticClassFields";
    const ignored = ignoreList.has(name) || (ignoresPrivateFields && publicField);
    if (ignored) return false;
    return isUnsupportedFeature(name, ecmaVersion, runtime, browserDetails);
  });

  if (unsupportedFeatures.length) {
    throw featureError(unsupportedFeatures, browserDetails, ecmaVersion, nodeTarget);
  }
  return { foundFeatures, unsupportedFeatures, browserDetails };
}

function getUnsupportedBrowsers(
  featureName,
  targetBrowsers,
  browserSupport = FEATURE_BROWSER_SUPPORT,
) {
  const support = browserSupport[featureName];
  if (!support) return [];
  if (!targetBrowsers?.length) return [];

  const unsupported = targetBrowsers.filter((browser) => {
    const versionAdded = support[browser.name];
    if (versionAdded === undefined) return false;
    return !isVersionSupported(browser.version, versionAdded);
  });

  return keepLowestVersionPerBrowser(unsupported).map((browser) => {
    const requiredVersion = getRequiredVersion(browser.version, support[browser.name]);
    return { name: browser.name, version: browser.version, requiredVersion };
  });
}

function hasEditionFailure({ features, ecmaVersion }, targetBrowsers) {
  return features?.some((name) =>
    requiresHigherEdition(name, ecmaVersion, targetBrowsers, FEATURE_BROWSER_SUPPORT[name]),
  );
}

function isVersionSupported(targetVersion, versionAdded) {
  if (Array.isArray(versionAdded)) {
    return versionAdded.some((period) => isSupportPeriod(targetVersion, period));
  }
  if (typeof versionAdded === "boolean") return versionAdded;

  return compareVersions(targetVersion, versionAdded) >= 0;
}

function compareVersions(a, b) {
  const aParts = String(a).split(".").map(Number);
  const bParts = String(b).split(".").map(Number);
  const length = Math.max(aParts.length, bParts.length);

  let index = 0;
  while (index < length) {
    const diff = (aParts[index] || 0) - (bParts[index] || 0);
    if (diff !== 0) return diff;
    index += 1;
  }

  return 0;
}

function formatFeatureWithBrowsers(featureName, unsupportedBrowsers) {
  const hasNoBrowsers = !unsupportedBrowsers || unsupportedBrowsers.length === 0;
  if (hasNoBrowsers) return featureName;

  const requirements = unsupportedBrowsers.map(formatBrowserRequirement).join(", ");
  return `${featureName} (${requirements})`;
}

function formatTargetBrowsers(targetBrowsers) {
  return targetBrowsers.map((browser) => `${browser.name} ${browser.version}`).join(", ");
}

const filterPolyfillableFeatures = (unsupportedFeatures, ignorePolyfillable) => {
  if (!ignorePolyfillable) return unsupportedFeatures;

  return filterPolyfilled(unsupportedFeatures, POLYFILLABLE_FEATURES);
};

const filterPolyfilled = (unsupportedFeatures, polyfills) => {
  const hasPolyfills = polyfills && polyfills.size > 0;
  if (!hasPolyfills) return unsupportedFeatures;
  return unsupportedFeatures.filter((feature) => !polyfills.has(feature));
};

function getPolyfillableFeatures(_library) {
  return POLYFILLABLE_FEATURES;
}

function detectInstalledPropertiesFromAST(ast, modules = new Set()) {
  const paths = new Set();
  const scope = createProgramScope(ast);
  const collect = (node) => {
    if (node.type === "SequenceExpression") return node.expressions.every(collect);
    if (collectRequires(node, scope, modules)) return true;
    if (isCommonJSHeader(node, scope)) return true;
    return collectInstalledPropertyPaths(node, paths, scope);
  };
  let inPrologue = true;
  ast.body.forEach((node) => {
    if (isStringLiteral(node.source)) {
      recordCoreJsModule(node.source.value, modules);
      return;
    }
    const skip = !inPrologue || node.directive;
    if (skip) return;
    const expression = node.type === "ExpressionStatement" ? node.expression : node;
    inPrologue = collect(expression);
  });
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

function collectFeatures(code, { ast, checkForPolyfills }) {
  const receivers = checkForPolyfills ? new Map() : undefined;
  const foundFeatures = detectFeaturesFromAST(ast, code, receivers);
  const names = Object.keys(foundFeatures).filter((name) => foundFeatures[name]);
  if (!checkForPolyfills) return { foundFeatures, found: names };

  const modules = new Set();
  const installed = detectInstalledPropertiesFromAST(ast, modules);
  const features = new Set(names);
  excludePolyfills(features, receivers, modules, installed);
  return { foundFeatures, found: Array.from(features) };
}

function featureError(features, browserDetails, ecmaVersion, nodeTarget) {
  const hasBrowserDetails = Object.keys(browserDetails).length > 0;
  const featureList = features
    .map((name) => formatFeatureWithBrowsers(name, browserDetails[name]))
    .join(", ");
  const reason = formatFailureReason(ecmaVersion, hasBrowserDetails, nodeTarget);
  const error = new Error(`Unsupported features detected: ${featureList}.${reason}`);
  return Object.assign(error, { type: "ES-Check", features, browserDetails, ecmaVersion });
}

function formatFailureReason(ecmaVersion, hasBrowserDetails, nodeTarget) {
  if (ecmaVersion === null) return "";
  if (!hasBrowserDetails) return ` These require a higher ES version than ${ecmaVersion}.`;
  const targets = nodeTarget ? "targets" : "target browsers";
  return ` These require a higher ES version than ${ecmaVersion} or are not supported by the ${targets}.`;
}

function getTargets({ targetBrowsers = [], nodeTarget }) {
  const targets = nodeTarget ? targetBrowsers.concat(nodeTarget) : targetBrowsers;
  return { nodeTarget, targetBrowsers, targets };
}

function isUnsupportedFeature(name, ecmaVersion, options, browserDetails) {
  const { nodeTarget, targetBrowsers, targets } = options;
  const support = FEATURE_BROWSER_SUPPORT[name];
  const unsupported = getUnsupportedBrowsers(name, targets);
  const missingNodeData = nodeTarget && support?.nodejs === undefined;
  if (missingNodeData) unsupported[unsupported.length] = nodeTarget;
  if (unsupported.length) {
    browserDetails[name] = unsupported;
    return true;
  }

  return requiresHigherEdition(name, ecmaVersion, targetBrowsers, support);
}

function requiresHigherEdition(name, ecmaVersion, targetBrowsers, support) {
  if (ecmaVersion === null) return false;
  const complete =
    targetBrowsers?.length &&
    targetBrowsers.every((browser) => support?.[browser.name] !== undefined);
  if (complete) return false;
  const minVersion = ES_FEATURES[name]?.minVersion ?? ES_GLOBAL_MIN_VERSION[name];
  return minVersion > ecmaVersion;
}

function formatBrowserRequirement({ name, version, requiredVersion }) {
  if (requiredVersion === undefined) return `${name} ${version} has unknown support`;
  const isNeverSupported = requiredVersion === false;
  if (isNeverSupported) return `${name} ${version} has no support`;
  return `${name} ${version} requires ${requiredVersion}`;
}

function keepLowestVersionPerBrowser(browsers) {
  const lowestByName = new Map();

  browsers.forEach((browser) => {
    const current = lowestByName.get(browser.name);
    const isLower = !current || compareVersions(browser.version, current.version) < 0;
    if (isLower) lowestByName.set(browser.name, browser);
  });

  return Array.from(lowestByName.values());
}

function getRequiredVersion(targetVersion, support) {
  if (!Array.isArray(support)) return support;
  const next = support.find((period) => {
    const added = period.version_added;
    if (typeof added !== "string") return false;
    return compareVersions(targetVersion, added) < 0;
  });
  return next?.version_added || false;
}

function isSupportPeriod(targetVersion, period) {
  const added = period.version_added;
  if (added === false) return false;
  const supportsStart = added === true || compareVersions(targetVersion, added) >= 0;
  if (!supportsStart) return false;
  const removed = period.version_removed;
  if (removed === true) return false;
  if (!removed) return true;
  return compareVersions(targetVersion, removed) < 0;
}

function excludePolyfills(features, featureReceivers, modules, installed) {
  const noPolyfills = !modules.size && !installed.size;
  if (noPolyfills) return;
  features.forEach((feature) => {
    const astInfo = ES_FEATURES[feature]?.astInfo;
    const receivers = Array.from(featureReceivers.get(feature) || []);
    const imported = hasImportedPolyfill(feature, modules, receivers);
    const covered = imported || isInstalledFeature(astInfo, installed, receivers);
    if (covered) features.delete(feature);
  });
}

function hasImportedPolyfill(feature, modules, receivers) {
  const owner = ES_FEATURES[feature]?.astInfo?.receiver;
  const mismatch = receivers.some((name) => TYPED_ARRAY_BUILTINS.has(name) && name !== owner);
  if (mismatch) return false;
  const required = FEATURE_CORE_JS_MODULES[feature];
  if (!required) return false;
  return [].concat(required).every((name) => modules.has(name));
}

function isInstalledFeature(astInfo, installed, receivers) {
  if (!astInfo?.property) return false;
  const types = [].concat(astInfo.nodeType);
  if (!types.includes("CallExpression")) return false;
  const { object, property, receiver } = astInfo;
  if (object) return installed.has(`${object}.${property}`);
  if (!receivers.length) return false;
  const targets = receiver === "Map" ? MAP_CONSTRUCTORS : receivers;
  return targets.every((name) => installed.has(`${name}.prototype.${property}`));
}

function recordCoreJsModule(specifier, modules) {
  const path = specifier.replace(/\.js$/, "");
  const prefix = "core-js/modules/";
  if (path.startsWith(prefix)) {
    modules.add(path.slice(prefix.length));
    return;
  }
  const entry = /^core-js\/(?:actual|es|features|full|stable)\/([\w-]+)\/([\w-]+)$/.exec(path);
  if (!entry) return;
  const name = CORE_JS_ENTRY_MODULES.get(`es.${entry[1]}.${entry[2]}`);
  if (name) modules.add(name);
}

function collectRequires(node, scope, modules) {
  const record = (call) => {
    if (call?.type !== "CallExpression") return false;
    if (getMemberPath(call.callee, scope) !== "require") return false;
    const singleArgument = call.arguments.length === 1;
    if (!singleArgument) return false;
    const specifier = getStaticStringValue(call.arguments[0]);
    if (!specifier) return false;
    recordCoreJsModule(specifier, modules);
    return true;
  };
  if (node.type !== "VariableDeclaration") return record(node);
  return node.declarations.every(({ id, init }) => isStaticRequireBinding(id) && record(init));
}

function isStaticRequireBinding(pattern) {
  const simple = !pattern || pattern.type === "Identifier";
  if (simple) return true;
  if (pattern.type === "ObjectPattern") return pattern.properties.every(isStaticRequireBinding);
  if (pattern.type === "ArrayPattern") return pattern.elements.every(isStaticRequireBinding);
  if (pattern.type === "RestElement") return isStaticRequireBinding(pattern.argument);
  if (pattern.type !== "Property") return false;
  const key = getPropertyName(pattern);
  const staticBinding = key !== undefined && isStaticRequireBinding(pattern.value);
  return staticBinding;
}

function collectInstalledPropertyPaths(node, paths, scope) {
  if (node.type === "FunctionDeclaration") return true;
  if (node.type === "EmptyStatement") return true;
  if (node.type === "BlockStatement") {
    const blockScope = createBlockScope(node, scope);
    return node.body.every((child) => collectInstalledPropertyPaths(child, paths, blockScope));
  }
  const expression = node.type === "ExpressionStatement" ? node.expression : node;
  const path = getDirectInstallPath(expression, scope) || getGuardedInstallPath(expression, scope);
  if (!path) return false;
  paths.add(path);
  return true;
}

function getGuardedInstallPath(node, scope) {
  if (node.type === "LogicalExpression") {
    if (node.operator !== "||") return null;
    return getMatchingInstallPath(node.left, node.right, scope);
  }

  if (node.type !== "IfStatement") return null;
  if (node.alternate) return null;
  if (!isUnaryNot(node.test)) return null;
  const statement = getSingleInstallStatement(node.consequent);
  if (statement?.type !== "ExpressionStatement") return null;
  return getMatchingInstallPath(node.test.argument, statement.expression, scope);
}

function getMatchingInstallPath(test, expression, scope) {
  const guard = getMemberPath(test, scope);
  const install = getDirectInstallPath(expression, scope);
  if (guard !== install) return null;
  return install;
}

function getDirectInstallPath(node, scope) {
  return getAssignedPropertyPath(node, scope) || getDefinedPropertyPath(node, scope);
}

function getAssignedPropertyPath(node, scope) {
  const isAssignment = isPlainAssignment(node);
  const isPropertyAssignment = isAssignment && node.left.type === "MemberExpression";
  const hasImplementation = FUNCTION_SCOPE_TYPES.has(node.right?.type);
  const isMethodAssignment = isPropertyAssignment && hasImplementation;
  return isMethodAssignment ? getMemberPath(node.left, scope) : null;
}

function getDefinedPropertyPath(node, scope) {
  if (node.type !== "CallExpression") return null;
  if (getMemberPath(node.callee, scope) !== OBJECT_DEFINE_PROPERTY) return null;
  const [target, key, descriptor] = node.arguments;
  if (!isStringLiteral(key)) return null;
  if (!hasMethodDescriptor(descriptor)) return null;
  const path = getMemberPath(target, scope);
  return getPropertyPath(path, key.value);
}

function hasMethodDescriptor(node) {
  if (node?.type !== "ObjectExpression") return false;
  let hasValue = false;
  for (const property of node.properties) {
    const name = getPropertyName(property);
    if (!isStaticDescriptorProperty(property, name)) return false;
    if (name === "value") hasValue = true;
  }
  return hasValue;
}

function isStaticDescriptorProperty(property, name) {
  if (property.type !== "Property") return false;
  if (property.kind !== "init") return false;
  const isFlag = DESCRIPTOR_FLAGS.has(name);
  const isBoolean = typeof property.value.value === "boolean";
  if (isFlag) return isBoolean;
  if (name !== "value") return false;
  return FUNCTION_SCOPE_TYPES.has(property.value.type);
}

function getSingleInstallStatement(node) {
  if (node.type !== "BlockStatement") return node;
  if (node.body.length !== 1) return null;
  return node.body[0];
}

module.exports = {
  detectFeatures,
  detectFeaturesFromAST,
  detectInstalledPropertiesFromAST,
  detectResourceManagementFromAST,
  filterPolyfilled,
  filterPolyfillableFeatures,
  getPolyfillableFeatures,
  compareVersions,
  isVersionSupported,
  getUnsupportedBrowsers,
  hasEditionFailure,
  formatFeatureWithBrowsers,
  formatTargetBrowsers,
  checkMap,
  normalizeNodeType,
  buildFeatureIndex,
  matchesFeature,
};
