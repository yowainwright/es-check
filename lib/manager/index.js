const glob = require("fast-glob");
const fs = require("fs");
const path = require("path");
const { CONFIG_FILES } = require("../constants");
const {
  createLogger,
  determineLogLevel,
  getIgnoreFile,
  parseCommaList,
  processBatchedFiles,
  readFile,
  warnAboutIgnoreFile,
} = require("../utils");
const { parseCode } = require("../parser");
const { mapErrorPosition } = require("../sourcemap");
const {
  detectFeatures,
  detectResourceManagementFromAST,
  getUnsupportedBrowsers,
  hasEditionFailure,
  formatTargetBrowsers,
} = require("../detector");
const {
  ECMA_VERSION_MAP,
  ECMA_VERSION_TO_NUMBER,
  LATEST_PARSER_VERSION,
} = require("../constants/es");
const {
  BROWSER_TO_ES_VERSION,
  BROWSERSLIST_TO_BCD,
  NODE_VERSION,
  UNVERSIONED_BROWSER_VERSIONS,
} = require("../constants/browserslist");

function runChecks(configs, loggerOrOptions) {
  const { isNodeAPI, logger } = determineInvocationType(loggerOrOptions);
  const { isDebug = false, isWarn = false } = determineLogLevel(logger) || {};
  const allErrors = [];
  const context = { logger, isDebug, isWarn, isNodeAPI, allErrors };

  for (const config of configs) {
    const result = processConfig(config, context);
    if (!result.shouldContinue) break;
  }

  const success = allErrors.length === 0;
  if (!isNodeAPI) process.exit(success ? 0 : 1);
  return { success, errors: allErrors };
}

function processConfig(config, context) {
  const { logger, isDebug, isWarn } = context;
  const ignoreFilePath = getIgnoreFile(config);
  if (ignoreFilePath) warnAboutIgnoreFile(ignoreFilePath, logger, isWarn);

  const invalid = { hasErrors: true, shouldContinue: true };
  const { isValid, nodeTarget, batchSize } = validateConfig(config, context);
  if (!isValid) return invalid;

  const { looseGlobMatching } = config;
  const globOpts = { nodir: true };
  const options = Object.assign({}, context, { globOpts, looseGlobMatching });
  const patterns = parseFilePatterns(config.files);
  const { files, hasError } = findFiles(patterns, options);
  if (hasError) return invalid;

  const version = determineEcmaVersion(config, context);
  if (version.hasError) return invalid;

  const { ecmaVersion } = version;
  const shouldLogVersion = isDebug && ecmaVersion;
  if (shouldLogVersion) logger.debug(`ES-Check: Going to check files using version ${ecmaVersion}`);
  const acornOpts = getParserOptions(config, ecmaVersion, context);
  const pathsToIgnore = [].concat(config.not || []);
  const filtered = filterIgnoredFiles(files, pathsToIgnore, globOpts);
  const ignoreList = parseIgnoreList(config);
  const checks = Object.assign({}, context, version, {
    nodeTarget,
    batchSize,
    acornOpts,
    ignoreList,
  });
  return checkFiles(filtered, config, checks);
}

function parseFilePatterns(configFilesValue) {
  const hasNoValue = !configFilesValue;
  if (hasNoValue) return [];

  const isArray = Array.isArray(configFilesValue);
  if (isArray) {
    return configFilesValue.map((p) => String(p).trim()).filter(Boolean);
  }

  const isString = typeof configFilesValue === "string";
  if (isString) return parseCommaList(configFilesValue);

  return [];
}

function validateConfig(config, options) {
  const batchSize = parseBatchSize(config.batchSize);
  if (batchSize === null) {
    return invalidConfig(options, "--batchSize requires a non-negative integer.");
  }

  const hasNodeTarget = config.checkNode !== undefined;
  if (hasNodeTarget) {
    const nodeTarget = getNodeTarget(config.checkNode);
    if (nodeTarget) return { isValid: true, nodeTarget, batchSize };
    return invalidConfig(
      options,
      "--checkNode requires a known Node.js version, such as 22 or 20.10.0.",
    );
  }

  const hasOtherTarget = config.ecmaVersion || config.checkBrowser;
  if (hasOtherTarget) return { isValid: true, batchSize };
  return invalidConfig(
    options,
    "No ecmaScript version, checkBrowser or checkNode option specified in configuration",
  );
}

function findFiles(patterns, options) {
  const { globOpts, looseGlobMatching, logger, isDebug } = options;
  const debugLooseGlob = looseGlobMatching && isDebug;
  if (debugLooseGlob) logger.debug("ES-Check: loose-glob-matching is set");
  const missingPatterns = !patterns.length && !looseGlobMatching;
  if (missingPatterns) {
    reportFileError(options, "No file patterns specified to check", "config");
    return { files: [], hasError: true };
  }

  let hasError = false;
  function matchPattern(pattern) {
    const matches = glob.sync(pattern, globOpts);
    const missing = !matches.length && !looseGlobMatching;
    if (missing) {
      hasError = true;
      reportFileError(options, `Did not find any files to check for pattern: ${pattern}`);
    }
    return matches;
  }

  const files = patterns.flatMap(matchPattern);
  if (files.length) return { files, hasError };
  if (looseGlobMatching) {
    logger?.warn("ES-Check: No file patterns specified or no files found (running in loose mode).");
  } else {
    const message = `Did not find any files to check across all patterns: ${patterns.join(", ")}`;
    reportFileError(options, message);
  }
  return { files, hasError };
}

function determineEcmaVersion(config, options) {
  const { logger, isWarn } = options;
  const { ecmaVersion: expectedEcmaVersion, checkBrowser } = config;
  const isBrowserslistCheck = expectedEcmaVersion === "checkBrowser" || checkBrowser;
  if (isBrowserslistCheck) return determineBrowserVersion(config, options);

  const nodeOnly = !expectedEcmaVersion && config.checkNode !== undefined;
  if (nodeOnly) return { ecmaVersion: null, targetBrowsers: [], hasError: false };

  const mappedVersion = ECMA_VERSION_MAP[expectedEcmaVersion];
  const isInvalidVersion = !mappedVersion;
  const isLegacyVersion = ["es3", "es4"].includes(expectedEcmaVersion);
  const hasLegacyWarning = isLegacyVersion && isWarn;

  if (hasLegacyWarning) {
    logger.warn(
      `ES-Check: ${expectedEcmaVersion} is not fully supported by the parser. Treating as ES5.`,
    );
  }

  if (isInvalidVersion) {
    const errorMessage = "Invalid ecmaScript version";
    const logMessage = `${errorMessage}, please pass a valid version, use --help for help`;
    handleESVersionError(options, { errorMessage, logMessage });
    return { ecmaVersion: null, targetBrowsers: [], hasError: true };
  }

  const ecmaVersion = String(ECMA_VERSION_TO_NUMBER[mappedVersion]);
  return { ecmaVersion, targetBrowsers: [], hasError: false };
}

function filterIgnoredFiles(files, pathsToIgnore, globOpts) {
  const hasNoIgnores = pathsToIgnore.length === 0;
  if (hasNoIgnores) return files;

  const expandedPathsToIgnore = pathsToIgnore.flatMap((path) => {
    const hasWildcard = path.includes("*");
    return hasWildcard ? glob.sync(path, globOpts) : [path];
  });

  const hasNoExpandedIgnores = expandedPathsToIgnore.length === 0;
  if (hasNoExpandedIgnores) return files;

  const isIgnored = (file) => expandedPathsToIgnore.some((value) => file.includes(value));
  return files.filter((file) => !isIgnored(file));
}

function createFileProcessor(config, options) {
  const { logger, isDebug } = options;

  return (file) => {
    const useCache = config.cache !== false;
    const { content: code, error: readError } = readFile(file, fs, useCache);

    const hasReadError = readError !== null;
    if (hasReadError) return readError;

    if (isDebug) {
      logger.debug(`ES-Check: checking ${file}`);
    }

    return checkFile(code, file, config, options);
  };
}

async function loadConfig(customConfigPath) {
  const logger = createLogger();

  try {
    const configPath = customConfigPath || findConfigFile();
    const hasNoConfig = !configPath;

    if (hasNoConfig) return [{}];

    const content = fs.readFileSync(configPath, "utf8");
    const parsed = JSON.parse(content);

    const isPackageJson = path.basename(configPath) === "package.json";
    const config = isPackageJson ? parsed.escheck : parsed;

    return Array.isArray(config) ? config : [config];
  } catch (err) {
    logger.error(`Error loading config: ${err.message}`);
    process.exit(1);
  }
}

function getESVersionForBrowser(browser, version) {
  const versions = BROWSER_TO_ES_VERSION[browser];
  if (!versions) return 5;
  const target = parseFloat(version);
  const supported = Object.keys(versions)
    .map(Number)
    .filter((release) => release <= target);
  if (supported.length) return versions[Math.max(...supported)];

  const modern = browser === "chrome" || browser === "firefox";
  return modern ? 6 : 5;
}

function getESVersionFromBrowserslist(options = {}) {
  return resolveBrowsers(options).ecmaVersion;
}

function getNodeTarget(version) {
  const validType = typeof version === "string" || Number.isSafeInteger(version);
  const isValid = validType && NODE_VERSION.test(version);
  if (!isValid) return null;
  const parts = String(version).split(".");
  const releaseLine = parts.slice(0, 2).join(".");
  const browserslistQuery = `node ${releaseLine}`;
  const [target] = getTargetBrowsers({ browserslistQuery });
  if (!target) return null;
  if (parts.length < 3) return target;
  const validPatch = Number.isSafeInteger(Number(parts[2]));
  if (!validPatch) return null;
  return Object.assign({}, target, { version });
}

function getTargetBrowsers(options = {}) {
  return resolveBrowsers(options).targetBrowsers;
}

function parseIgnoreList(options) {
  if (!options) return new Set();
  const lists = [].concat(options.ignore || [], options.allowList || []);
  const strings = lists.filter((value) => typeof value === "string");
  const ignoreList = new Set(strings.flatMap(parseCommaList));
  const file = getIgnoreFile(options);
  if (!file) return ignoreList;

  const features = readIgnoreFile(file);
  for (const feature of features) {
    const valid = feature && typeof feature === "string";
    if (valid) ignoreList.add(feature.trim());
  }
  return ignoreList;
}

function determineInvocationType(loggerOrOptions) {
  if (!loggerOrOptions) {
    return { isNodeAPI: true, logger: null };
  }

  const hasLoggerMethods = loggerOrOptions.info || loggerOrOptions.error;
  const isOptionsObject = typeof loggerOrOptions === "object" && !hasLoggerMethods;

  if (isOptionsObject) {
    return { isNodeAPI: true, logger: loggerOrOptions.logger || null };
  }

  return { isNodeAPI: false, logger: loggerOrOptions };
}

function handleESVersionError(options, details = options) {
  const { logger, isNodeAPI, allErrors } = options;
  const { errorMessage, logMessage = errorMessage, file = "config" } = details;

  if (logger) logger.error(logMessage);

  if (!isNodeAPI) {
    process.exit(1);
    return { shouldContinue: false, hasErrors: true };
  }
  const err = new Error(errorMessage);
  appendError(allErrors, { err, file });
  return { shouldContinue: true, hasErrors: true };
}

function parseBatchSize(value = 0) {
  const decimal = typeof value === "string" && /^\d+$/.test(value);
  const size = decimal ? Number(value) : value;
  const valid = Number.isSafeInteger(size) && size >= 0;
  return valid ? size : null;
}

function invalidConfig(options, errorMessage) {
  handleESVersionError(options, { errorMessage });
  return { isValid: false };
}

function determineBrowserVersion(config, options) {
  const { logger, isDebug } = options;
  let targets;
  try {
    targets = resolveBrowsers(config);
  } catch (err) {
    const errorMessage = `Error determining ES version from browserslist: ${err.message}`;
    handleESVersionError(options, { errorMessage, file: "browserslist" });
    return { ecmaVersion: null, targetBrowsers: [], hasError: true };
  }

  const { targetBrowsers } = targets;
  const ecmaVersion = String(targets.ecmaVersion);
  if (isDebug) {
    logger.debug(
      `ES-Check: Using ES${ecmaVersion} based on browserslist configuration (target browsers: ${formatTargetBrowsers(targetBrowsers)})`,
    );
  }
  return { ecmaVersion, targetBrowsers, hasError: false };
}

function getParserOptions(config, ecmaVersion, context) {
  const { logger, isDebug } = context;
  const useLatestForParsing = config.checkFeatures || ecmaVersion === null;
  const targetEsVersion = parseInt(ecmaVersion, 10);

  const parserEcmaVersion = useLatestForParsing ? LATEST_PARSER_VERSION : targetEsVersion;
  const acornOpts = { ecmaVersion: parserEcmaVersion, silent: true };

  const isModule = config.module;
  if (isModule) {
    acornOpts.sourceType = "module";
    if (isDebug) logger.debug("ES-Check: esmodule is set");
  }

  const allowsHashBang = config.allowHashBang;
  if (allowsHashBang) {
    acornOpts.allowHashBang = true;
    if (isDebug) logger.debug("ES-Check: allowHashBang is set");
  }
  return acornOpts;
}

function checkFiles(files, config, options) {
  const { logger, isDebug, ignoreList } = options;
  const debugIgnores = isDebug && ignoreList.size;
  if (debugIgnores) {
    logger.debug("ES-Check: ignoring features:", Array.from(ignoreList).join(", "));
  }

  const count = files.length;
  if (count) {
    logger?.info(`ES-Check: checking ${count} file${count === 1 ? "" : "s"}...`);
  }

  const processFile = createFileProcessor(config, options);
  const results = processBatchedFiles(files, processFile, options.batchSize);
  const errors = results.filter((result) => result !== null);
  return processConfigResult(errors, options);
}

function processConfigResult(errors, options) {
  const { logger, isNodeAPI, allErrors, ecmaVersion, nodeTarget } = options;
  const hasFileErrors = errors.length > 0;

  if (hasFileErrors) {
    logErrors(errors, options);
    errors.forEach((error) => appendError(allErrors, error));

    const isExiting = !isNodeAPI;
    if (isExiting) {
      process.exit(1);
    }

    return { hasErrors: true, shouldContinue: false };
  }

  if (logger) {
    const es = ecmaVersion && `ES${ecmaVersion}`;
    const node = nodeTarget && `Node.js ${nodeTarget.version}`;
    const targets = [es, node].filter(Boolean).join(" and ");
    logger.info(`✓ ES-Check passed! All files are ${targets} compatible.`);
  }

  return { hasErrors: false, shouldContinue: true };
}

function reportFileError(options, errorMessage, file = "glob") {
  const logMessage = `ES-Check: ${errorMessage}.`;
  handleESVersionError(options, { errorMessage, logMessage, file });
}

function readIgnoreFile(file) {
  try {
    const content = fs.readFileSync(file, "utf8").trim();
    if (!content) return [];
    const features = JSON.parse(content)?.features;
    return Array.isArray(features) ? features : [];
  } catch (err) {
    const missing = err.code === "ENOENT";
    const reason = missing ? `Ignore file not found: ${file}` : err.message;
    throw new Error(`Failed to parse ignore file: ${reason}`);
  }
}

function checkFile(code, file, config, options) {
  const { acornOpts, ecmaVersion, isDebug, logger, targetBrowsers, nodeTarget } = options;
  const needsFullAST = config.checkFeatures || nodeTarget;
  const parserOptions = needsFullAST
    ? acornOpts
    : Object.assign({}, acornOpts, {
        locations: false,
        ranges: false,
        onComment: null,
      });

  const parsed = parseCode(code, parserOptions, file, config);
  if (parsed.error) {
    if (isDebug) {
      logger.debug(`ES-Check: failed to parse file: ${file} \n - error: ${parsed.error.err}`);
    }
    return parsed.error;
  }

  if (!config.checkFeatures) {
    const syntaxError = checkResourceManagementSyntax(
      parsed.ast,
      ecmaVersion,
      file,
      targetBrowsers,
    );
    const done = syntaxError || !nodeTarget;
    if (done) return syntaxError;
  }
  return checkFeatures(parsed, file, config, options);
}

function checkFeatures(parsed, file, config, options) {
  const { ast, sourceCode } = parsed;
  const { ignoreList, ecmaVersion, isDebug, logger, targetBrowsers, nodeTarget } = options;
  const checkTarget = config.checkFeatures && ecmaVersion !== null;
  const esVersion = checkTarget ? parseInt(ecmaVersion, 10) : null;
  const browserTargets = checkTarget ? targetBrowsers : [];

  try {
    const { foundFeatures } = detectFeatures(sourceCode, esVersion, ignoreList, {
      ast,
      checkForPolyfills: config.checkForPolyfills,
      ignorePolyfillable: config.ignorePolyfillable,
      targetBrowsers: browserTargets,
      nodeTarget,
    });
    if (isDebug) {
      const details = JSON.stringify(foundFeatures, null, 2);
      logger.debug(`Features found in ${file}: ${details}`);
    }
  } catch (err) {
    const isESCheckFeatureError = err.type === "ES-Check" && err.features;
    if (isESCheckFeatureError) {
      return { err, file, stack: err.stack };
    }
    throw err;
  }

  return null;
}

function checkResourceManagementSyntax(ast, ecmaVersion, file, targetBrowsers) {
  const needsEditionCheck = Number(ecmaVersion) === 17;
  if (!needsEditionCheck) return null;
  const found = detectResourceManagementFromAST(ast);
  const hasBrowserTargets = targetBrowsers?.length > 0;
  const unsupported = Array.from(found).filter((name) => {
    if (!hasBrowserTargets) return true;
    return getUnsupportedBrowsers(name, targetBrowsers).length > 0;
  });
  if (unsupported.length === 0) return null;
  const err = new SyntaxError(
    `Unsupported syntax detected: ${unsupported.join(", ")}. Requires ES2027.`,
  );
  return { err, file, stack: err.stack };
}

function logErrors(errors, options) {
  const { logger } = options;
  if (!logger) return;
  logger.error(formatCheckFailure(errors, options));

  for (const error of errors) {
    const hasLocation = error.line !== null && error.line !== undefined;
    const mapped = hasLocation
      ? mapErrorPosition(error.file, error.line, error.column)
      : { file: error.file, line: error.line, column: error.column };

    const locationInfo = hasLocation ? ` at ${mapped.file}:${mapped.line}:${mapped.column}` : "";

    logger.info(`
      ES-Check Error:
      ----
      · erroring file: ${mapped.file}${locationInfo}
      · error: ${error.err}
      · see the printed err.stack below for context
      ----\n
      ${error.stack}
    `);
  }
}

function formatCheckFailure(errors, { ecmaVersion, nodeTarget, targetBrowsers }) {
  const count = errors.length;
  if (!nodeTarget) return `ES-Check: there were ${count} ES version matching errors.`;

  const files = count === 1 ? "file" : "files";
  if (ecmaVersion === null) {
    return `ES-Check: Node.js ${nodeTarget.version} check failed for ${count} ${files}.`;
  }

  const editionFailed = errors.some(({ err }) => hasEditionFailure(err, targetBrowsers));
  const edition = editionFailed && ECMA_VERSION_MAP[ecmaVersion].toUpperCase();
  const runtimes = collectFailedTargets(errors);
  const targets = [edition, formatTargetBrowsers(runtimes)].filter(Boolean).join(", ");
  const summary = `ES-Check: compatibility check failed for ${count} ${files}.`;
  if (!targets) return summary;
  return `${summary} Affected targets: ${targets}.`;
}

function collectFailedTargets(errors) {
  const failures = errors.flatMap(({ err }) => Object.values(err.browserDetails ?? {}));
  const seen = new Set();
  const targets = [];
  for (const target of failures.flat()) {
    const key = `${target.name}@${target.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets[targets.length] = target;
  }
  return targets;
}

function findConfigFile() {
  const configPath = CONFIG_FILES.map((place) => path.resolve(process.cwd(), place)).find(
    (configPath) => fs.existsSync(configPath),
  );

  if (configPath) return configPath;

  const pkgPath = path.resolve(process.cwd(), "package.json");
  const pkgExists = fs.existsSync(pkgPath);

  if (!pkgExists) return null;

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const hasEscheckConfig = pkg.escheck !== undefined;

  return hasEscheckConfig ? pkgPath : null;
}

function resolveBrowsers(options = {}) {
  const browserslist = require("browserslist");
  const { browserslistPath, browserslistEnv, browserslistQuery } = options;
  const invalid = [browserslistPath, browserslistEnv].some(
    (value) => value != null && typeof value !== "string",
  );
  if (invalid) throw new TypeError("browserslistPath and browserslistEnv must be strings.");
  let browsers;
  try {
    browsers = browserslist(browserslistQuery ?? null, {
      config: browserslistPath,
      env: browserslistEnv,
    });
  } catch {
    return { ecmaVersion: 5, targetBrowsers: [] };
  }

  const entries = browsers.map((entry) => entry.split(" "));
  const targetBrowsers = entries.map(toTargetBrowser).filter(Boolean);
  const ecmaVersion = getMinimumESVersion(entries);
  return { ecmaVersion, targetBrowsers };
}

function getMinimumESVersion(entries) {
  const minimum = entries.reduce((lowest, [name, version]) => {
    const oldEdge = name === "edge" && parseInt(version, 10) < 79;
    const legacyBrowser = name === "ie" || oldEdge;
    if (legacyBrowser) return 5;
    if (!BROWSER_TO_ES_VERSION[name]) return lowest;
    return Math.min(lowest, getESVersionForBrowser(name, version));
  }, Infinity);
  return Number.isFinite(minimum) ? minimum : 5;
}

function toTargetBrowser([browserslistName, version]) {
  const name = BROWSERSLIST_TO_BCD[browserslistName];
  const parsedVersion = parseBrowserVersion(version);

  const isUnknownBrowser = !name;
  const isUnknownVersion = parsedVersion === null;
  const isUnknownTarget = isUnknownBrowser || isUnknownVersion;
  if (isUnknownTarget) return null;

  return { name, version: parsedVersion, browserslistName };
}

function parseBrowserVersion(version) {
  const hasVersion = typeof version === "string" && version.length > 0;
  if (!hasVersion) return null;

  const lowerBound = version.split("-")[0];
  const isUnversioned = UNVERSIONED_BROWSER_VERSIONS.has(lowerBound);
  if (isUnversioned) return null;

  return lowerBound;
}

function appendError(allErrors, error) {
  allErrors[allErrors.length] = error;
}

module.exports = {
  runChecks,
  loadConfig,
  processConfig,
  parseFilePatterns,
  validateConfig,
  findFiles,
  determineEcmaVersion,
  filterIgnoredFiles,
  createFileProcessor,
  parseIgnoreList,
  determineInvocationType,
  handleESVersionError,
  getESVersionFromBrowserslist,
  getESVersionForBrowser,
  getTargetBrowsers,
  getNodeTarget,
};
