const acorn = require("acorn");

function parseCode(code, acornOpts, file, options = {}) {
  let processedCode = code;
  let lineOffsets = null;
  const stripTypes = shouldStripTypeScript(file, options);
  if (stripTypes) {
    try {
      const result = stripTypeScript(code);
      processedCode = result.code;
      lineOffsets = result.lineOffsets;
    } catch (err) {
      return parseError(err, file);
    }
  }

  try {
    const ast = acorn.parse(processedCode, acornOpts);
    return { ast, sourceCode: processedCode, error: null };
  } catch (err) {
    const hasLocation = err.loc?.line && err.loc.column;
    if (!hasLocation) return parseError(err, file);
    const { line, column } = mapPosition(err.loc.line, err.loc.column, lineOffsets);
    return parseError(err, file, line, column);
  }
}

function stripTypeScript(code) {
  const isInvalidCode = !code || typeof code !== "string";
  if (isInvalidCode) {
    return { code, lineOffsets: null };
  }

  const runtime = detectRuntime();
  const isNodeRuntime = runtime === "node";
  const isBunRuntime = runtime === "bun";
  const isDenoRuntime = runtime === "deno";

  if (isNodeRuntime) {
    return { code: stripTypesInNode(code), lineOffsets: null };
  }

  if (isBunRuntime) {
    return stripTypesInBun(code);
  }

  if (isDenoRuntime) {
    return stripTypesInDeno();
  }

  throw new Error("es-check execution on TypeScript files is not supported in this runtime");
}

function detectRuntime() {
  if (typeof Deno !== "undefined") {
    return "deno";
  }
  if (typeof Bun !== "undefined") {
    return "bun";
  }
  return "node";
}

function stripTypesInNode(code, moduleAPI = require("module")) {
  if (typeof moduleAPI.stripTypeScriptTypes === "function") {
    return moduleAPI.stripTypeScriptTypes(code, { mode: "strip" });
  }
  throw new Error("es-check execution on TypeScript files requires Node.js v22.13.0+");
}

function stripTypesInBun(code) {
  const hasBunTranspiler = typeof Bun !== "undefined" && typeof Bun.Transpiler !== "undefined";
  if (hasBunTranspiler) {
    const transpiler = new Bun.Transpiler({ loader: "ts" });
    const stripped = transpiler.transformSync(code);
    const lineOffsets = buildLineOffsets(code, stripped);
    return { code: stripped, lineOffsets };
  }
  throw new Error("es-check execution on TypeScript files requires Bun v1.0.0+");
}

function stripTypesInDeno() {
  throw new Error(
    "es-check execution on TypeScript files is not supported in Deno (Deno has native TypeScript support)",
  );
}

function buildLineOffsets(original, stripped) {
  const originalLines = original.split("\n");
  const strippedLines = stripped.split("\n");
  const lineCount = Math.max(originalLines.length, strippedLines.length);

  return Array.from({ length: lineCount }, (_item, i) => {
    const origLen = (originalLines[i] || "").length;
    const stripLen = (strippedLines[i] || "").length;
    return origLen - stripLen;
  });
}

function mapPosition(line, column, lineOffsets) {
  const hasNoOffsets = !lineOffsets || lineOffsets.length === 0;
  if (hasNoOffsets) return { line, column };

  const lineIndex = line - 1;
  const isBelowRange = lineIndex < 0;
  const isAboveRange = lineIndex >= lineOffsets.length;
  const isOutOfBounds = isBelowRange || isAboveRange;
  if (isOutOfBounds) return { line, column };

  const offset = lineOffsets[lineIndex];
  const adjustedColumn = column + offset;
  return { line, column: adjustedColumn };
}

function shouldStripTypeScript(file, options) {
  const enabled = options.typescript || options.ts;
  const hasExtension = file?.endsWith(".ts") || file?.endsWith(".tsx");
  return enabled && hasExtension;
}

function parseError(err, file, line = null, column = null) {
  const error = { err, stack: err.stack, file, line, column };
  return { ast: null, error };
}

module.exports = {
  parseCode,
  stripTypeScript,
  detectRuntime,
  stripTypesInNode,
  stripTypesInBun,
  stripTypesInDeno,
  buildLineOffsets,
  mapPosition,
};
