const es = require("./es");
const browserslist = require("./browserslist");
const polyfills = require("./polyfills");

const ARRAY_METHODS = new Set(["slice", "filter", "map", "concat", "from", "of"]);

const receiverHeuristics = {
  ARRAY_CONSTRUCTOR_FUNCTIONS: new Set(["Array"].concat(Array.from(ARRAY_METHODS))),
  ARRAY_LIKE_NAMES: new Set(["arr", "array", "list", "items", "values", "arguments"]),
  ARRAY_METHODS,
  COMMON_NON_SET_NAMES: new Set([
    "settings",
    "setup",
    "setter",
    "setstate",
    "setvalue",
    "setdata",
    "setitem",
    "setinterval",
    "settimeout",
    "offset",
    "dataset",
    "reset",
    "asset",
    "charset",
    "onset",
    "subset",
    "mindset",
    "closet",
    "baseset",
  ]),
  MAP_CONSTRUCTORS: new Set(["Map", "WeakMap"]),
};

const CONFIG_FILES = [".escheckrc", ".escheckrc.json"];

const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};
const COLORS = {
  error: "\x1b[31m",
  warn: "\x1b[33m",
  info: "\x1b[36m",
  debug: "\x1b[90m",
  reset: "\x1b[0m",
};

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_DIGITS = new Map(Array.from(BASE64_CHARS, (char, index) => [char, index]));
const VLQ_BASE_SHIFT = 5;
const VLQ_BASE = 1 << VLQ_BASE_SHIFT;
const VLQ_BASE_MASK = VLQ_BASE - 1;
const VLQ_CONTINUATION_BIT = VLQ_BASE;

module.exports = Object.assign({}, es, browserslist, polyfills, receiverHeuristics, {
  CONFIG_FILES,
  LEVELS,
  COLORS,
  BASE64_DIGITS,
  VLQ_BASE_SHIFT,
  VLQ_BASE,
  VLQ_BASE_MASK,
  VLQ_CONTINUATION_BIT,
});
