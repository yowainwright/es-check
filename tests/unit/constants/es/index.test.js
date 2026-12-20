const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  ECMA_VERSION_MAP,
  ECMA_VERSION_TO_NUMBER,
  JS_VERSIONS,
  VERSION_ORDER,
  LATEST_PARSER_VERSION,
  ES_GLOBAL_MIN_VERSION,
  ES_FEATURES,
  FEATURE_BUILTIN,
  GUARD_SIBLING_GROUPS,
} = require("../../../../lib/constants/es");
const { FEATURE_BROWSER_SUPPORT } = require("../../../../lib/constants");

test("ECMA_VERSION_MAP resolves numeric and named versions", () => {
  assert.equal(ECMA_VERSION_MAP[3], "es5");
  assert.equal(ECMA_VERSION_MAP[5], "es5");
  assert.equal(ECMA_VERSION_MAP[6], "es2015");
  assert.equal(ECMA_VERSION_MAP.es5, "es5");
  assert.equal(ECMA_VERSION_MAP.es6, "es2015");
  assert.equal(ECMA_VERSION_MAP.es2015, "es2015");
  assert.equal(ECMA_VERSION_MAP.es2025, "es2025");
  assert.equal(ECMA_VERSION_TO_NUMBER.es2025, 16);
});

test("JS_VERSIONS includes supported CLI aliases", () => {
  assert(Array.isArray(JS_VERSIONS));
  ["es3", "es5", "es6", "es2015", "es2025"].forEach((version) => {
    assert(JS_VERSIONS.includes(version));
  });
});

test("VERSION_ORDER lists editions chronologically", () => {
  assert(Array.isArray(VERSION_ORDER));
  assert.equal(VERSION_ORDER[0], "es5");
  assert.equal(VERSION_ORDER[1], "es2015");
  assert(VERSION_ORDER.includes("es2025"));
  assert(VERSION_ORDER.indexOf("es5") < VERSION_ORDER.indexOf("es2015"));
  assert(VERSION_ORDER.indexOf("es2015") < VERSION_ORDER.indexOf("es2016"));
  assert(VERSION_ORDER.indexOf("es2024") < VERSION_ORDER.indexOf("es2025"));
});

test("LATEST_PARSER_VERSION should be a valid number", () => {
  assert.equal(typeof LATEST_PARSER_VERSION, "number");
  assert(LATEST_PARSER_VERSION >= 2026, "Should be at least ES2026");
});

test("LATEST_PARSER_VERSION should be reasonable for current year", () => {
  const maxReasonableVersion = new Date().getFullYear() + 5;
  assert(LATEST_PARSER_VERSION <= maxReasonableVersion, "Should not be too far in the future");
  assert(LATEST_PARSER_VERSION >= 2026, "Should be recent enough");
});

test("global availability follows the maintained ES data", () => {
  assert.equal(ECMA_VERSION_TO_NUMBER.es2025, 16);
  assert.equal(ES_GLOBAL_MIN_VERSION.Proxy, 6);
  assert.equal(ES_GLOBAL_MIN_VERSION.AggregateError, 12);
  assert.equal(ES_GLOBAL_MIN_VERSION.Iterator, 16);
});

test("GUARD_SIBLING_GROUPS lists guardable features from a TC39 proposal", () => {
  GUARD_SIBLING_GROUPS.forEach(({ source, features }) => {
    assert.match(source, /^https:\/\/github\.com\/tc39\/proposal-/);
    features.forEach((name) => {
      const astInfo = ES_FEATURES[name]?.astInfo;
      assert.ok(astInfo?.property, name);
      assert.ok(astInfo.object || FEATURE_BUILTIN.test(name), name);
    });
  });
});

test("GUARD_SIBLING_GROUPS lists each feature once", () => {
  const names = GUARD_SIBLING_GROUPS.flatMap(({ features }) => features);
  assert.equal(new Set(names).size, names.length);
});

test("GUARD_SIBLING_GROUPS features share browser support", () => {
  GUARD_SIBLING_GROUPS.forEach(({ source, features }) => {
    const [first, ...rest] = features.map((name) => FEATURE_BROWSER_SUPPORT[name]);
    assert.ok(first, source);
    rest.forEach((support) => assert.deepEqual(support, first, source));
  });
});
