const { describe, it, before, after } = require("node:test");
const assert = require("node:assert");
const {
  getESVersionFromBrowserslist,
  getESVersionForBrowser,
  getNodeTarget,
  getTargetBrowsers,
} = require("../../../lib/core/browserslist");
const fs = require("fs");
const path = require("path");

describe("Node.js targets", () => {
  it("uses the Browserslist release for a partial version", () => {
    for (const version of [22, "20.10"]) {
      const [target] = getTargetBrowsers({ browserslistQuery: `node ${version}` });
      assert.strictEqual(target.name, "nodejs");
      assert.deepStrictEqual(getNodeTarget(version), target);
    }
  });

  it("preserves explicit patch versions on known release lines", () => {
    assert.deepStrictEqual(getNodeTarget("18.20.8"), {
      name: "nodejs",
      version: "18.20.8",
      browserslistName: "node",
    });
    assert.strictEqual(getNodeTarget("18.999.0"), null);
  });
});

before(() => {
  fs.writeFileSync(
    path.join(__dirname, ".browserslistrc-modern"),
    "last 2 Chrome versions\nlast 2 Firefox versions",
  );

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-legacy"), "IE 11");

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-mixed"), "last 2 Chrome versions\nIE 11");

  fs.writeFileSync(
    path.join(__dirname, ".browserslistrc-env"),
    "[modern]\nlast 2 Chrome versions\nlast 2 Firefox versions\n\n[legacy]\nIE 11",
  );

  fs.writeFileSync(path.join(__dirname, ".browserslistrc-old-edge"), "Edge 18");
});

after(() => {
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-modern"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-legacy"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-mixed"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-env"));
  fs.unlinkSync(path.join(__dirname, ".browserslistrc-old-edge"));
});

describe("getESVersionFromBrowserslist", () => {
  it("should determine ES6+ for modern browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-modern"),
    });
    assert(esVersion >= 6, "ES version should be 6 or higher for modern browsers");
  });

  it("should determine ES5 for legacy browsers (IE)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-legacy"),
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 for IE 11");
  });

  it("should determine ES5 for mixed browser support (lowest common denominator)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-mixed"),
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 when IE 11 is included");
  });

  it("should respect the browserslist environment", () => {
    const modernEsVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "modern",
    });
    assert(modernEsVersion >= 6, "ES version should be 6 or higher for modern environment");

    const legacyEsVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "legacy",
    });
    assert.strictEqual(legacyEsVersion, 5, "ES version should be 5 for legacy environment");
  });

  it("should default to ES5 if no browserslist config is found", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistPath: path.join(__dirname, "non-existent-file"),
    });
    assert.strictEqual(esVersion, 5, "ES version should default to 5 if no config is found");
  });

  it("should determine ES12+ for Safari 14+", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "Safari >= 14",
    });
    assert(esVersion >= 12, "ES version should be 12 or higher for Safari 14+");
  });

  it("should determine correct ES version for modern Chrome versions", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "Chrome >= 100",
    });
    assert(esVersion >= 11, "ES version should be 11 or higher for Chrome >= 100");
  });

  it("should determine ES14 for Chrome 111", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 111",
    });
    assert.strictEqual(esVersion, 14, "ES version should be 14 for Chrome 111");
  });

  it("should return ES5 if browserslist throws an error", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "invalid query",
    });
    assert.strictEqual(esVersion, 5, "ES version should default to 5 on error");
  });

  it("should return ES5 for a query that matches no browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "> 99.99%",
    });
    assert.strictEqual(esVersion, 5, "ES version should be 5 for no matching browsers");
  });

  it("should return minimum ES version when browsers have different support levels (issue #382)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100, chrome 51",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Should return ES6 (minimum) when mixing modern Firefox with older Chrome",
    );
  });

  it("should filter out unknown browsers and use minimum of known browsers", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 100, chrome 60",
    });
    assert.strictEqual(
      esVersion,
      9,
      "Should return ES9 as the minimum between Chrome 100 (ES14) and Chrome 60 (ES9)",
    );
  });

  it("should return ES5 when only unknown browsers are specified", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "kaios 2.5",
    });
    assert.strictEqual(esVersion, 5, "Should return ES5 when no known browsers are in the query");
  });

  it("should return correct version for single browser query", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 97",
    });
    assert.strictEqual(esVersion, 14, "Single browser Chrome 97 should return ES14");
  });

  it("should return same version when all browsers have same ES level", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 97, firefox 104, edge 97",
    });
    assert.strictEqual(esVersion, 14, "All ES14 browsers should return ES14");
  });

  it("should handle three browsers with different ES versions and return minimum", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 117, firefox 52, safari 14",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Firefox 52 (ES6) should be the minimum among Chrome 117 (ES15), Firefox 52 (ES6), Safari 14 (ES12)",
    );
  });

  it("should return ES6 for chrome 6, firefox 100 (exact issue #382 case)", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100, chrome 6",
    });
    assert.strictEqual(
      esVersion,
      6,
      "Should return ES6 (from Chrome 6) even when Firefox 100 supports ES13",
    );
  });

  it("should return ES6 for chrome 6 alone", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "chrome 6",
    });
    assert.strictEqual(esVersion, 6, "Chrome 6 should return ES6 (fallback for very old Chrome)");
  });

  it("should return ES13 for firefox 100 alone", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "firefox 100",
    });
    assert.strictEqual(esVersion, 13, "Firefox 100 should return ES13");
  });

  it("should always choose minimum when mixing old and new versions", () => {
    const testCases = [
      {
        query: "chrome 51, firefox 119",
        expected: 6,
        description: "Chrome 51 (ES6) vs Firefox 119 (ES15)",
      },
      {
        query: "safari 10, chrome 136",
        expected: 6,
        description: "Safari 10 (ES6) vs Chrome 136 (ES16)",
      },
      {
        query: "edge 80, firefox 90, chrome 80",
        expected: 11,
        description: "Edge 80 (ES11) vs Firefox 90 (ES13) vs Chrome 80 (ES11)",
      },
    ];

    testCases.forEach(({ query, expected, description }) => {
      const esVersion = getESVersionFromBrowserslist({
        browserslistQuery: query,
      });
      assert.strictEqual(esVersion, expected, `${description} should return ES${expected}`);
    });
  });
});

describe("getESVersionForBrowser", () => {
  it("should return default ES5 for an unknown browser", () => {
    assert.strictEqual(getESVersionForBrowser("nonexistentbrowser", "1.0"), 5);
  });

  it("should return default ES5 for a known browser with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("safari", "9"), 5);
  });

  it("should return ES6 for Chrome with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("chrome", "40"), 6);
  });

  it("should return ES6 for Firefox with a version lower than any defined", () => {
    assert.strictEqual(getESVersionForBrowser("firefox", "40"), 6);
  });

  it("should return ES14 for Chrome 111", () => {
    assert.strictEqual(getESVersionForBrowser("chrome", "111"), 14);
  });

  it("should return ES15 for Chrome 120", () => {
    const esVersion = getESVersionForBrowser("chrome", "120");
    assert.strictEqual(esVersion, 15, "Chrome 120 should map to ES15");
  });

  it("should return ES9 for Chrome 60 to support object spread (issue #383)", () => {
    const esVersion = getESVersionForBrowser("chrome", "60");
    assert.strictEqual(esVersion, 9, "Chrome 60 should map to ES9 to support object spread syntax");
  });

  it("should return ES8 for Chrome 58", () => {
    const esVersion = getESVersionForBrowser("chrome", "58");
    assert.strictEqual(esVersion, 8, "Chrome 58 should map to ES8");
  });

  it("should return ES6 for ios_saf 9.x versions", () => {
    assert.strictEqual(getESVersionForBrowser("ios_saf", "9.0-9.2"), 6);
    assert.strictEqual(getESVersionForBrowser("ios_saf", "9.3"), 6);
  });

  it("should select syntax targets for mobile browser release numbers", () => {
    const cases = [
      ["and_chr", "55", 7],
      ["and_chr", "60", 9],
      ["and_ff", "100", 13],
      ["and_ff", "104", 14],
      ["samsung", "4", 5],
      ["samsung", "5", 6],
      ["samsung", "6", 8],
      ["samsung", "6.2-6.4", 8],
      ["samsung", "8", 8],
      ["samsung", "8.2", 9],
      ["samsung", "9.2", 10],
      ["samsung", "23", 14],
      ["samsung", "24", 15],
      ["op_mob", "12.1", 5],
      ["op_mob", "43", 8],
      ["op_mob", "44", 9],
      ["op_mob", "80", 15],
    ];

    cases.forEach(([browser, version, expected]) => {
      assert.strictEqual(getESVersionForBrowser(browser, version), expected);
    });
  });
});

describe("getESVersionFromBrowserslist - mobile", () => {
  it("should recognize mobile-only queries", () => {
    ["last 1 and_chr version", "last 1 and_ff version", "samsung 24", "op_mob 80"].forEach(
      (browserslistQuery) => {
        const esVersion = getESVersionFromBrowserslist({ browserslistQuery });
        assert.ok(esVersion >= 6, `${browserslistQuery} should support ES6 syntax`);
      },
    );
  });

  it("should include mobile targets when choosing the lowest ES version", () => {
    const cases = [
      ["chrome 136, samsung 5", 6],
      ["chrome 136, op_mob 80", 15],
      ["samsung 24, ios_saf 15.4", 14],
      ["samsung 24, ie 11", 5],
      ["samsung 24, kaios 2.5", 15],
    ];

    cases.forEach(([browserslistQuery, expected]) => {
      assert.strictEqual(getESVersionFromBrowserslist({ browserslistQuery }), expected);
    });
  });
});

describe("getESVersionFromBrowserslist - ios", () => {
  it("should return ES6 for ios >= 9 query since iOS Safari 9 supports ES6 object shorthand and arrow functions", () => {
    const esVersion = getESVersionFromBrowserslist({
      browserslistQuery: "ios >= 9",
    });
    assert.strictEqual(esVersion, 6, "ios >= 9 should return ES6");
  });
});

describe("getTargetBrowsers", () => {
  it("should map browserslist names to browser-compat-data identifiers", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "ios_saf 15.4, firefox 120, chrome 120",
    });

    assert.deepStrictEqual(browsers, [
      { name: "chrome", version: "120", browserslistName: "chrome" },
      { name: "firefox", version: "120", browserslistName: "firefox" },
      { name: "safari_ios", version: "15.4", browserslistName: "ios_saf" },
    ]);
  });

  it("should map mobile browserslist names to their browser-compat-data identifiers", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "last 1 and_chr version, last 1 and_ff version",
    });
    const names = browsers.map((browser) => browser.name);

    assert.deepStrictEqual(names, ["chrome_android", "firefox_android"]);
  });

  it("should use the lower bound of version ranges", () => {
    const browsers = getTargetBrowsers({ browserslistQuery: "ios_saf 15.0-15.1" });

    assert.deepStrictEqual(browsers, [
      { name: "safari_ios", version: "15.0", browserslistName: "ios_saf" },
    ]);
  });

  it("should skip unknown browsers and unversioned releases", () => {
    const browsers = getTargetBrowsers({
      browserslistQuery: "op_mini all, safari TP, kaios 3.0-3.1, chrome 120",
    });

    assert.deepStrictEqual(browsers, [
      { name: "chrome", version: "120", browserslistName: "chrome" },
    ]);
  });

  it("should respect browserslist config path and environment", () => {
    const browsers = getTargetBrowsers({
      browserslistPath: path.join(__dirname, ".browserslistrc-env"),
      browserslistEnv: "legacy",
    });

    assert.deepStrictEqual(browsers, [{ name: "ie", version: "11", browserslistName: "ie" }]);
  });

  it("should return an empty list when browserslist fails", () => {
    const browsers = getTargetBrowsers({ browserslistQuery: "not a real query ???" });

    assert.deepStrictEqual(browsers, []);
  });
});
