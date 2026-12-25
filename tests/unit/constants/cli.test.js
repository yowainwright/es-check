const { test } = require("node:test");
const assert = require("node:assert/strict");
const { BOOLEAN_FLAGS, COMPLETION_OPTIONS } = require("../../../lib/constants/cli");

test("completion offers both runtime flags, and only --checkNode takes a version", () => {
  assert.ok(COMPLETION_OPTIONS.includes("checkBrowser"));
  assert.ok(COMPLETION_OPTIONS.includes("checkNode"));
  assert.ok(BOOLEAN_FLAGS.has("checkBrowser"));
  assert.ok(!BOOLEAN_FLAGS.has("checkNode"));
});
