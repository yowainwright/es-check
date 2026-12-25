const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const {
  processBatchedFiles,
  readFile,
  clearFileCache,
  getFileCacheStats,
  supportsColor,
  createLogger,
  determineLogLevel,
  warnAboutIgnoreFile,
} = require("../../lib/utils");

const testDir = path.join(__dirname, "test-files-helpers");

function cleanupTestDir() {
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
}

describe("File cache and batches", () => {
  beforeEach(() => {
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }
    clearFileCache();
  });

  afterEach(() => {
    clearFileCache();
    cleanupTestDir();
  });

  it("readFile() should read file successfully", () => {
    const testFile = path.join(testDir, "test.js");
    fs.writeFileSync(testFile, "var x = 5;");

    const result = readFile(testFile, fs, false);

    assert.strictEqual(result.error, null);
    assert.strictEqual(result.content, "var x = 5;");
  });

  it("readFile() should return error for non-existent file", () => {
    const testFile = path.join(testDir, "nonexistent.js");

    const result = readFile(testFile, fs, false);

    assert.strictEqual(result.content, null);
    assert(result.error);
    assert(result.error.err);
    assert.strictEqual(result.error.file, testFile);
    assert(result.error.stack);
  });

  it("readFile() should use cache when useCache is true", () => {
    const testFile = path.join(testDir, "cached.js");
    fs.writeFileSync(testFile, "var cached = true;");

    const result1 = readFile(testFile, fs, true);
    assert.strictEqual(result1.content, "var cached = true;");

    fs.writeFileSync(testFile, "var cached = false;");

    const result2 = readFile(testFile, fs, true);
    assert.strictEqual(result2.content, "var cached = true;");
  });

  it("readFile() should not use cache when useCache is false", () => {
    const testFile = path.join(testDir, "not-cached.js");
    fs.writeFileSync(testFile, "var cached = true;");

    const result1 = readFile(testFile, fs, false);
    assert.strictEqual(result1.content, "var cached = true;");

    fs.writeFileSync(testFile, "var cached = false;");

    const result2 = readFile(testFile, fs, false);
    assert.strictEqual(result2.content, "var cached = false;");
  });

  it("readFile() should update cache when reading with useCache true", () => {
    const testFile = path.join(testDir, "update-cache.js");
    fs.writeFileSync(testFile, "var x = 1;");

    readFile(testFile, fs, true);

    const stats = getFileCacheStats();
    assert.strictEqual(stats.size, 1);
    assert(stats.keys.includes(testFile));
  });

  it("processBatchedFiles() should process all files when batchSize is 0", () => {
    const files = ["file1.js", "file2.js", "file3.js"];
    const processedFiles = [];

    const processor = (file) => {
      processedFiles.push(file);
      return file;
    };

    const results = processBatchedFiles(files, processor, 0);

    assert.strictEqual(results.length, 3);
    assert.deepStrictEqual(results, files);
    assert.deepStrictEqual(processedFiles.sort(), files.sort());
  });

  it("processBatchedFiles() should process all files when batchSize is negative", () => {
    const files = ["file1.js", "file2.js"];
    const processor = (file) => file.toUpperCase();

    const results = processBatchedFiles(files, processor, -1);

    assert.strictEqual(results.length, 2);
    assert.deepStrictEqual(results, ["FILE1.JS", "FILE2.JS"]);
  });

  it("processBatchedFiles() should process files in batches when batchSize is specified", () => {
    const files = ["file1.js", "file2.js", "file3.js", "file4.js", "file5.js"];

    const processor = (file) => {
      return file;
    };

    const results = processBatchedFiles(files, processor, 2);

    assert.strictEqual(results.length, 5);
    assert.deepStrictEqual(results, files);
  });

  it("processBatchedFiles() should handle empty file array", () => {
    const files = [];
    const processor = (file) => file;

    const results = processBatchedFiles(files, processor, 10);

    assert.strictEqual(results.length, 0);
    assert.deepStrictEqual(results, []);
  });

  it("processBatchedFiles() should handle batchSize larger than file count", () => {
    const files = ["file1.js", "file2.js"];
    const processor = (file) => file;

    const results = processBatchedFiles(files, processor, 10);

    assert.strictEqual(results.length, 2);
    assert.deepStrictEqual(results, files);
  });

  it("processBatchedFiles() should process with actual file reading", () => {
    const file1 = path.join(testDir, "batch1.js");
    const file2 = path.join(testDir, "batch2.js");

    fs.writeFileSync(file1, "var a = 1;");
    fs.writeFileSync(file2, "var b = 2;");

    const processor = (file) => {
      const result = readFile(file, fs, false);
      return result.content;
    };

    const results = processBatchedFiles([file1, file2], processor, 1);

    assert.strictEqual(results.length, 2);
    assert.strictEqual(results[0], "var a = 1;");
    assert.strictEqual(results[1], "var b = 2;");
  });

  it("clearFileCache() should clear the cache", () => {
    const testFile = path.join(testDir, "to-clear.js");
    fs.writeFileSync(testFile, "var x = 1;");

    readFile(testFile, fs, true);

    let stats = getFileCacheStats();
    assert.strictEqual(stats.size, 1);

    clearFileCache();

    stats = getFileCacheStats();
    assert.strictEqual(stats.size, 0);
    assert.deepStrictEqual(stats.keys, []);
  });

  it("getFileCacheStats() should return empty stats when cache is empty", () => {
    const stats = getFileCacheStats();

    assert.strictEqual(stats.size, 0);
    assert.deepStrictEqual(stats.keys, []);
  });

  it("getFileCacheStats() should return correct stats after caching files", () => {
    const file1 = path.join(testDir, "stats1.js");
    const file2 = path.join(testDir, "stats2.js");

    fs.writeFileSync(file1, "var x = 1;");
    fs.writeFileSync(file2, "var y = 2;");

    readFile(file1, fs, true);
    readFile(file2, fs, true);

    const stats = getFileCacheStats();

    assert.strictEqual(stats.size, 2);
    assert.strictEqual(stats.keys.length, 2);
    assert(stats.keys.includes(file1));
    assert(stats.keys.includes(file2));
  });

  it("getFileCacheStats() should not count files read without cache", () => {
    const file1 = path.join(testDir, "no-cache.js");
    fs.writeFileSync(file1, "var x = 1;");

    readFile(file1, fs, false);

    const stats = getFileCacheStats();
    assert.strictEqual(stats.size, 0);
  });
});

describe("supportsColor()", () => {
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("should use native hasColors() when available", () => {
    const mockStream = {
      hasColors: () => true,
      isTTY: false,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, true);
  });

  it("should fallback when hasColors() not available and stream is not TTY", () => {
    const mockStream = {
      isTTY: false,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, false);
  });

  it("should return false when NO_COLOR is set", () => {
    process.env.NO_COLOR = "1";
    const mockStream = {
      isTTY: true,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, false);
  });

  it("should return false when NODE_DISABLE_COLORS is set", () => {
    process.env.NODE_DISABLE_COLORS = "1";
    const mockStream = {
      isTTY: true,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, false);
  });

  it("should return true when FORCE_COLOR is set", () => {
    delete process.env.NO_COLOR;
    delete process.env.NODE_DISABLE_COLORS;
    process.env.FORCE_COLOR = "1";
    const mockStream = {
      isTTY: true,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, true);
  });

  it("should return true for TTY with no color env vars", () => {
    delete process.env.NO_COLOR;
    delete process.env.NODE_DISABLE_COLORS;
    delete process.env.FORCE_COLOR;

    const mockStream = {
      isTTY: true,
    };

    const result = supportsColor(mockStream);
    assert.strictEqual(result, true);
  });
});

describe("createLogger()", () => {
  it("should create logger with debug level when verbose is true", () => {
    const logger = createLogger({ verbose: true });
    assert.strictEqual(logger.isLevelEnabled("debug"), true);
  });

  it("should create logger with warn level when quiet is true", () => {
    const logger = createLogger({ quiet: true });
    assert.strictEqual(logger.isLevelEnabled("warn"), true);
    assert.strictEqual(logger.isLevelEnabled("info"), false);
  });
});

describe("determineLogLevel()", () => {
  it("should return null for invalid loggers", () => {
    assert.strictEqual(determineLogLevel(null), null);
    assert.strictEqual(determineLogLevel(undefined), null);
    assert.strictEqual(determineLogLevel({}), null);
  });

  it("should return level flags for valid logger", () => {
    const mockLogger = {
      isLevelEnabled: (level) => {
        return level === "info" || level === "error";
      },
    };

    const result = determineLogLevel(mockLogger);
    assert.deepStrictEqual(result, {
      isDebug: false,
      isWarn: false,
      isInfo: true,
      isError: true,
    });
  });
});

describe("Ignore file warnings", () => {
  it("warnAboutIgnoreFile() should not warn when ignoreFile is not provided", () => {
    const warnings = [];
    const logger = {
      warn: (msg) => warnings.push(msg),
      isLevelEnabled: () => true,
    };

    warnAboutIgnoreFile(undefined, logger);

    assert.strictEqual(warnings.length, 0);
  });

  it("warnAboutIgnoreFile() should warn when ignoreFile does not exist", () => {
    const warnings = [];
    const logger = {
      warn: (msg) => warnings.push(msg),
      isLevelEnabled: () => true,
    };

    warnAboutIgnoreFile("/nonexistent/path/to/file.json", logger);

    assert.strictEqual(warnings.length, 1);
    assert.match(warnings[0], /does not exist or is not accessible/);
  });

  it("warnAboutIgnoreFile() should not warn when logger level is not enabled", () => {
    const warnings = [];
    const logger = {
      warn: (msg) => warnings.push(msg),
      isLevelEnabled: () => false,
    };

    warnAboutIgnoreFile("/nonexistent/path.json", logger);

    assert.strictEqual(warnings.length, 0);
  });
});
