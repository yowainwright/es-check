const fs = require("fs");
const {
  BASE64_DIGITS,
  VLQ_BASE_SHIFT,
  VLQ_BASE_MASK,
  VLQ_CONTINUATION_BIT,
} = require("../constants");

class SourceMapConsumer {
  constructor(sourceMapData) {
    this.version = sourceMapData.version;
    this.sources = sourceMapData.sources || [];
    this.names = sourceMapData.names || [];
    this.mappings = sourceMapData.mappings || "";
    this.file = sourceMapData.file;
    this.sourceRoot = sourceMapData.sourceRoot || "";
    this._parsedMappings = parseMappings(this.mappings, this.sources, this.names);
  }

  originalPositionFor({ line, column }) {
    const closest = findClosestMapping(this._parsedMappings, line, column);
    const hasNoClosest = !closest;
    const hasNoSource = hasNoClosest || !closest.source;

    if (hasNoSource) {
      return {
        source: null,
        line: null,
        column: null,
        name: null,
      };
    }

    const source = buildSourcePath(this.sourceRoot, closest.source);

    return {
      source,
      line: closest.originalLine,
      column: closest.originalColumn,
      name: closest.name || null,
    };
  }

  destroy() {
    this._parsedMappings = null;
  }
}

function mapErrorPosition(file, line, column) {
  const consumer = loadSourceMap(file);
  const hasNoConsumer = !consumer;

  if (hasNoConsumer) {
    return { file, line, column };
  }

  const original = consumer.originalPositionFor({ line, column });
  consumer.destroy();

  const hasOriginalSource = original.source !== null;

  return hasOriginalSource
    ? { file: original.source, line: original.line, column: original.column }
    : { file, line, column };
}

function loadSourceMap(file) {
  const mapFile = `${file}.map`;

  try {
    const mapExists = fs.existsSync(mapFile);
    if (!mapExists) return null;

    const mapContent = fs.readFileSync(mapFile, "utf8");
    const sourceMapData = JSON.parse(mapContent);

    const isValidVersion = sourceMapData.version === 3;
    if (!isValidVersion) return null;

    return new SourceMapConsumer(sourceMapData);
  } catch {
    return null;
  }
}

function parseMappings(mappingsString, sources, names) {
  const lines = mappingsString.split(";");

  const initialState = {
    generatedLine: 1,
    previousGeneratedColumn: 0,
    previousSourceIndex: 0,
    previousSourceLine: 0,
    previousSourceColumn: 0,
    previousNameIndex: 0,
    sources,
    names,
  };

  const result = lines.reduce(
    (acc, line) => {
      const parsed = parseLine(line, acc.state);
      return {
        mappings: acc.mappings.concat(parsed.mappings),
        state: parsed.nextState,
      };
    },
    { mappings: [], state: initialState },
  );

  return result.mappings;
}

function parseLine(line, state) {
  const initialState = Object.assign({}, state, { previousGeneratedColumn: 0 });
  const result = line.split(",").reduce(
    (acc, segment) => {
      if (!segment) return acc;
      const values = decodeVLQ(segment);
      if (!values.length) return acc;
      const mapping = parseSegment(values, acc.state);
      const mappings = acc.mappings.concat(mapping);
      const next = advanceSegment(acc.state, mapping);
      return { mappings, state: next };
    },
    { mappings: [], state: initialState },
  );

  const generatedLine = state.generatedLine + 1;
  const nextState = Object.assign({}, result.state, { generatedLine });
  return { mappings: result.mappings, nextState };
}

function parseSegment(values, state) {
  const generatedColumn = state.previousGeneratedColumn + values[0];
  const sourceIndex = addDelta(state.previousSourceIndex, values[1]);
  const originalLine = addDelta(state.previousSourceLine + 1, values[2]);
  const originalColumn = addDelta(state.previousSourceColumn, values[3]);
  const nameIndex = addDelta(state.previousNameIndex, values[4]);
  const source = sourceIndex === null ? null : state.sources[sourceIndex];
  const name = nameIndex === null ? null : state.names[nameIndex];
  return {
    generatedLine: state.generatedLine,
    generatedColumn,
    sourceIndex,
    source,
    originalLine,
    originalColumn,
    nameIndex,
    name,
  };
}

function addDelta(previous, delta) {
  if (delta === undefined) return null;
  return previous + delta;
}

function advanceSegment(state, mapping) {
  const previousSourceIndex = mapping.sourceIndex ?? state.previousSourceIndex;
  const previousSourceLine =
    mapping.originalLine === null ? state.previousSourceLine : mapping.originalLine - 1;
  const previousSourceColumn = mapping.originalColumn ?? state.previousSourceColumn;
  const previousNameIndex = mapping.nameIndex ?? state.previousNameIndex;
  return Object.assign({}, state, {
    previousGeneratedColumn: mapping.generatedColumn,
    previousSourceIndex,
    previousSourceLine,
    previousSourceColumn,
    previousNameIndex,
  });
}

function decodeVLQ(str) {
  let values = [];
  let index = 0;

  while (index < str.length) {
    const decoded = decodeVLQValue(str, index);
    values = values.concat(decoded.value);
    index = decoded.nextIndex;
  }

  return values;
}

function decodeVLQValue(str, startIndex) {
  let result = 0;
  let shift = 0;
  let continuation = false;
  let index = startIndex;

  do {
    const reachedEnd = index >= str.length;
    if (reachedEnd) break;

    const char = str[index];
    index += 1;

    const digit = BASE64_DIGITS.get(char);
    const invalidDigit = digit === undefined;
    if (invalidDigit) break;

    continuation = !!(digit & VLQ_CONTINUATION_BIT);
    const digitValue = digit & VLQ_BASE_MASK;
    result += digitValue << shift;
    shift += VLQ_BASE_SHIFT;
  } while (continuation);

  const isNegative = result & 1;
  const signedResult = result >> 1;
  const finalValue = isNegative ? -signedResult : signedResult;

  return { value: finalValue, nextIndex: index };
}

function findClosestMapping(mappings, targetLine, targetColumn) {
  const sameLine = mappings.filter((m) => m.generatedLine === targetLine);
  const hasSameLine = sameLine.length > 0;

  if (!hasSameLine) return null;

  const withDistance = sameLine.map((mapping) => ({
    mapping,
    distance: Math.abs(mapping.generatedColumn - targetColumn),
  }));

  const closest = withDistance.reduce((best, current) => {
    if (!best) return current;
    const isCloser = current.distance < best.distance;
    return isCloser ? current : best;
  }, null);

  return closest.mapping;
}

function buildSourcePath(sourceRoot, source) {
  const hasSourceRoot = sourceRoot && sourceRoot.length > 0;
  const combined = hasSourceRoot ? `${sourceRoot}/${source}` : source;
  return combined.replace(/\/+/g, "/");
}

module.exports = {
  loadSourceMap,
  mapErrorPosition,
  SourceMapConsumer,
};
