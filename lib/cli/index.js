#!/usr/bin/env node

"use strict";

const pkg = require("../../package.json");
const { loadConfig, runChecks, createLogger } = require("../index");
const { format } = require("node:util");
const { JS_VERSIONS, ECMA_VERSION_MAP } = require("../constants/es");
const {
  BOOLEAN_FLAGS,
  SUPPORTED_SHELLS,
  COMPLETION_COMMANDS,
  COMPLETION_OPTIONS,
  HELP,
  BASH_COMPLETION,
  ZSH_COMPLETION,
} = require("../constants/cli");
const { getIgnoreFile, parseCommaList } = require("../utils");

if (require.main === module) {
  const { options, positional } = parseArgs(process.argv);

  const isVersionRequest = options.V || options.version;
  if (isVersionRequest) {
    showVersion(pkg.version);
    process.exit(0);
  }

  const isHelpRequest = options.h || options.help;
  if (isHelpRequest) {
    showHelp(pkg.version);
    process.exit(0);
  }

  const isCompletionCommand = positional[0] === "completion";
  if (isCompletionCommand) {
    const shell = positional[1] || "bash";
    handleCompletionCommand(shell);
    process.exit(0);
  }

  const ecmaVersion = positional[0];
  const files = positional.slice(1);

  handleMainCommand(ecmaVersion, files, options);
}

function parseArgs(argv) {
  const options = {};
  let positional = [];
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    const isOption = arg.startsWith("-");
    if (!isOption) {
      positional = positional.concat(arg);
      continue;
    }
    const isLong = arg.startsWith("--");
    const [name, ...values] = isLong ? arg.slice(2).split("=") : [setShortFlags(arg, options)];
    if (values.length) {
      options[name] = values.join("=");
      continue;
    }

    const next = argv[i + 1];
    const takesValue = hasOptionValue(name, next);
    options[name] = takesValue ? next : true;
    if (takesValue) i++;
  }
  return { options, positional };
}

function showHelp(version) {
  console.log(format(HELP, version));
}

function showVersion(version) {
  console.log(version);
}

function buildConfig(ecmaVersion, files, options, baseConfig = {}) {
  const hasVersion = ecmaVersion !== undefined;
  const features = resolveFeatureOptions(options, baseConfig, hasVersion);
  const config = Object.assign({}, baseConfig, features);
  config.batchSize = valueOrDefault(options.batchSize, baseConfig.batchSize);
  if (!files) return config;

  config.not = parseOptionList(options.not, baseConfig.not);
  config.cache = resolveCacheOption(options, baseConfig);
  config.light = valueOrDefault(options.light, baseConfig.light);
  config.allowHashBang = options.allowHashBang || options["allow-hash-bang"];
  config.typescript = valueOrDefault(options.typescript ?? options.ts, baseConfig.typescript);
  config.looseGlobMatching = options.looseGlobMatching;
  if (hasVersion) config.ecmaVersion = ecmaVersion;
  if (files.length) config.files = files;
  else if (options.files !== undefined) config.files = parseCommaList(options.files);
  return config;
}

function getCompletionScript(shell, commands, options) {
  const isBash = shell === "bash";
  if (isBash) return generateBashCompletion("es-check", commands, options);

  const isZsh = shell === "zsh";
  if (isZsh) return generateZshCompletion("es-check", commands, options);

  return null;
}

function generateBashCompletion(cmdName, commands, options) {
  const name = cmdName.replace(/-/g, "_");
  const flags = options.map((option) => "--" + option).join(" ");
  const versions = completionVersions().join(" ");
  return format(BASH_COMPLETION, name, commands.join(" "), flags, versions, cmdName, name, cmdName);
}

function generateZshCompletion(cmdName, commands, options) {
  const name = cmdName.replace(/-/g, "_");
  const flags = options.map((opt) => `"--${opt}[Option description]"`).join("\n    ");
  const list = commands.map((cmd) => `"${cmd}:Command description"`).join("\n    ");
  const versions = completionVersions().map((version) => {
    const edition = version === "es3" ? version : ECMA_VERSION_MAP[version];
    return `"${version}:ECMAScript ${edition.slice(2)}"`;
  });
  return format(ZSH_COMPLETION, cmdName, name, versions.join("\n    "), list, flags, name);
}

function resolveFeatureOptions(options, config, hasEcmaVersion = false) {
  const isModule = resolveBooleanOption(options.module, config.module);
  const checkNode = valueOrDefault(options.checkNode, config.checkNode);
  const checkFeatures = resolveBooleanOption(options.checkFeatures, config.checkFeatures);
  const checkForPolyfills = resolveBooleanOption(
    options.checkForPolyfills,
    config.checkForPolyfills,
  );
  const checks = { module: isModule, checkNode, checkFeatures, checkForPolyfills };
  const browsers = resolveBrowserOptions(options, config, hasEcmaVersion);
  const ignores = resolveIgnoreOptions(options, config);
  return Object.assign({}, checks, browsers, ignores);
}

function handleCompletionCommand(shell) {
  const logger = createLogger();

  const isSupportedShell = SUPPORTED_SHELLS.includes(shell);

  if (!isSupportedShell) {
    logger.error(
      `Shell "${shell}" not supported for completion. Supported shells: ${SUPPORTED_SHELLS.join(", ")}`,
    );
    process.exit(1);
  }

  const completionScript = getCompletionScript(shell, COMPLETION_COMMANDS, COMPLETION_OPTIONS);

  logger.info(completionScript);
}

async function handleMainCommand(version, args, options) {
  const logger = createLogger(options);
  const configs = await loadConfig(options.config);
  const { ecmaVersion, files } = resolveArguments(version, args, options, configs[0]);
  const conflictingFiles = files.length > 0 && options.files;
  if (conflictingFiles) {
    logger.error("Cannot pass in both [files...] argument and --files flag at the same time!");
    process.exit(1);
  }

  const hasArguments = ecmaVersion || files.length || options.files;
  const selected = hasArguments ? [configs[0]] : configs;
  if (!selected.length) {
    logger.error("No configuration found. Please provide command line arguments or a config file.");
    process.exit(1);
  }
  const patterns = hasArguments ? files : undefined;
  const checks = selected.map((config) => buildConfig(ecmaVersion, patterns, options, config));
  return runChecks(checks, logger);
}

function resolveArguments(version, files, options, config) {
  const browser = resolveBooleanOption(options.checkBrowser);
  const checkNode = valueOrDefault(options.checkNode, config?.checkNode);
  const runtime = browser || checkNode !== undefined;
  const isVersion = version === "checkBrowser" || Object.hasOwn(ECMA_VERSION_MAP, version);
  const unknownVersion = version !== undefined && !isVersion;
  const isFile = runtime && unknownVersion;
  if (!isFile) return { ecmaVersion: version, files };
  const ecmaVersion = browser ? "checkBrowser" : undefined;
  const patterns = [version].concat(files);
  return { ecmaVersion, files: patterns };
}

function completionVersions() {
  return JS_VERSIONS.filter((version) => version !== "es4" && version !== "checkBrowser");
}

function resolveBrowserOptions(options, config, hasEcmaVersion) {
  const browserDefault = hasEcmaVersion ? undefined : config.checkBrowser;
  const checkBrowser = resolveBooleanOption(options.checkBrowser, browserDefault);
  const queryDefault = options.browserslistPath ? undefined : config.browserslistQuery;
  const browserslistQuery = valueOrDefault(options.browserslistQuery, queryDefault);
  const browserslistPath = valueOrDefault(options.browserslistPath, config.browserslistPath);
  const browserslistEnv = valueOrDefault(options.browserslistEnv, config.browserslistEnv);
  const browsers = { checkBrowser, browserslistQuery, browserslistPath, browserslistEnv };
  const inheritedTarget = !hasEcmaVersion && config.ecmaVersion === "checkBrowser";
  const disabled = options.checkBrowser === false || options.checkBrowser === "false";
  const clearTarget = inheritedTarget && disabled;
  if (clearTarget) browsers.ecmaVersion = undefined;
  return browsers;
}

function resolveBooleanOption(value, fallback) {
  const option = valueOrDefault(value, fallback);
  const enabled = option === true || option === "true";
  return enabled;
}

function resolveIgnoreOptions(options, config) {
  const ignoreFilePath = getIgnoreFile(options);
  const ignore = valueOrDefault(options.ignore, config.ignore);
  const ignoreFile = valueOrDefault(ignoreFilePath, config.ignoreFile);
  const allowList = valueOrDefault(options.allowList, config.allowList);
  const polyfillable = valueOrDefault(options.ignorePolyfillable, config.ignorePolyfillable);
  const ignorePolyfillable = polyfillable === "false" ? false : polyfillable;
  return { ignore, ignoreFile, allowList, ignorePolyfillable };
}

function parseOptionList(value, defaultValue) {
  if (!value) return defaultValue;
  return parseCommaList(value);
}

function resolveCacheOption(options, baseConfig) {
  if (options.noCache) return false;
  return valueOrDefault(baseConfig.cache, true);
}

function valueOrDefault(value, defaultValue) {
  if (value !== undefined) return value;
  return defaultValue;
}

function hasOptionValue(key, next) {
  const isValue = next !== undefined && !next.startsWith("-");
  if (!isValue) return false;
  return !BOOLEAN_FLAGS.has(key);
}

function setShortFlags(arg, options) {
  const flags = arg.slice(1);
  for (const flag of flags.slice(0, -1)) options[flag] = true;
  return flags.at(-1);
}

module.exports = {
  parseArgs,
  showHelp,
  showVersion,
  buildConfig,
  resolveFeatureOptions,
  getCompletionScript,
  generateBashCompletion,
  generateZshCompletion,
};
