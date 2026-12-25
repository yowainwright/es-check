const fs = require("fs");
const util = require("util");
const { LEVELS, COLORS } = require("./constants");

const fileCache = new Map();
let cacheHits = 0;
let cacheMisses = 0;

function createLogger(options = {}) {
  const silent = options.silent;
  const noColor = options.noColor || options["no-color"];
  const useColors = supportsColor(process.stdout) && !noColor;
  let level = "info";
  if (options.verbose) level = "debug";
  else if (options.quiet) level = "warn";
  const currentLevel = LEVELS[level];
  const isLevelEnabled = (name) => LEVELS[name] <= currentLevel;

  function log(name, ...args) {
    const enabled = !silent && isLevelEnabled(name);
    if (!enabled) return;
    const isError = name === "error" || name === "warn";
    const stream = isError ? process.stderr : process.stdout;
    const message = args
      .map((arg) => (typeof arg === "string" ? arg : util.inspect(arg, { depth: null })))
      .join(" ");
    const output = `${name}: ${message}`;
    const formatted = useColors ? `${COLORS[name]}${output}${COLORS.reset}` : output;
    stream.write(formatted + "\n");
  }

  return {
    error: log.bind(null, "error"),
    warn: log.bind(null, "warn"),
    info: log.bind(null, "info"),
    debug: log.bind(null, "debug"),
    isLevelEnabled,
  };
}

function determineLogLevel(logger) {
  const hasLogger = logger !== null && logger !== undefined;
  const hasIsLevelEnabled = hasLogger && typeof logger.isLevelEnabled === "function";

  if (!hasIsLevelEnabled) return null;

  return {
    isDebug: logger.isLevelEnabled("debug"),
    isWarn: logger.isLevelEnabled("warn"),
    isInfo: logger.isLevelEnabled("info"),
    isError: logger.isLevelEnabled("error"),
  };
}

function supportsColor(stream = process.stdout) {
  const hasNativeSupport = typeof stream.hasColors === "function";
  if (hasNativeSupport) {
    return stream.hasColors();
  }

  const isTTY = stream.isTTY;
  const colorsDisabled = process.env.NO_COLOR || process.env.NODE_DISABLE_COLORS;
  if (!isTTY) return false;
  return !colorsDisabled;
}

function processBatchedFiles(files, processor, batchSize = 0) {
  if (batchSize <= 0) {
    return files.map(processor);
  }

  let results = [];
  for (let i = 0; i < files.length; i += batchSize) {
    const batch = files.slice(i, i + batchSize);
    const batchResults = batch.map(processor);
    results = results.concat(batchResults);
  }

  return results;
}

function readFile(file, fs, useCache = false) {
  const cached = useCache && fileCache.has(file);
  if (cached) {
    cacheHits++;
    return fileCache.get(file);
  }

  if (useCache) cacheMisses++;
  let result;
  try {
    const content = fs.readFileSync(file, "utf8");
    result = { content, error: null };
  } catch (err) {
    const error = { err, file, stack: err.stack };
    result = { content: null, error };
  }

  if (useCache) fileCache.set(file, result);
  return result;
}

function clearFileCache() {
  fileCache.clear();
  cacheHits = 0;
  cacheMisses = 0;
}

function getFileCacheStats() {
  const total = cacheHits + cacheMisses;
  const hasNoReads = total === 0;
  const hitPercent = ((cacheHits / total) * 100).toFixed(2);
  const hitRate = hasNoReads ? "0.00%" : hitPercent + "%";

  return {
    size: fileCache.size,
    keys: Array.from(fileCache.keys()),
    hits: cacheHits,
    misses: cacheMisses,
    hitRate,
  };
}

function warnAboutIgnoreFile(ignoreFilePath, logger, isWarn = logger?.isLevelEnabled?.("warn")) {
  const hasIgnoreFile = ignoreFilePath !== undefined && ignoreFilePath !== null;
  const shouldCheck = hasIgnoreFile && isWarn;
  if (!shouldCheck) return;
  const ignoreFileExists = fs.existsSync(ignoreFilePath);
  if (!ignoreFileExists) {
    logger.warn(`Warning: Ignore file '${ignoreFilePath}' does not exist or is not accessible`);
  }
}

function getIgnoreFile(options) {
  return options.ignoreFile || options["ignore-file"];
}

function parseCommaList(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

module.exports = {
  supportsColor,
  createLogger,
  determineLogLevel,
  processBatchedFiles,
  readFile,
  clearFileCache,
  getFileCacheStats,
  getIgnoreFile,
  parseCommaList,
  warnAboutIgnoreFile,
};
