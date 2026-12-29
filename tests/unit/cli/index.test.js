const { describe, it } = require("node:test");
const assert = require("node:assert");
const { spawnSync } = require("node:child_process");
const { createUniqueConfigFile, removeConfigFile } = require("../../helpers");
const { version } = require("../../../package.json");
const {
  generateBashCompletion,
  generateZshCompletion,
  getCompletionScript,
  parseArgs,
  buildConfig,
  resolveFeatureOptions,
} = require("../../../lib/cli");

const cli = require.resolve("../../../lib/cli");
const nodeCanStripTypes = typeof require("node:module").stripTypeScriptTypes === "function";
const nodeStripOptions = nodeCanStripTypes
  ? {}
  : { skip: "requires Node.js v22.13.0+ native TypeScript stripping" };

function runCli(...args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
}

describe("CLI configuration", () => {
  it("rejects a missing --batchSize instead of skipping incompatible files", () => {
    const result = runCli("--checkNode", "18", "./tests/fixtures/es14.js", "--batchSize");
    assert.strictEqual(result.status, 1);
    assert.match(result.stderr, /--batchSize/);
    assert.doesNotMatch(result.stdout, /passed/);
  });

  it("validates --batchSize when the files come from configuration", (t) => {
    const config = { ecmaVersion: "es5", files: ["tests/fixtures/es5.js"], batchSize: 1 };
    const path = createUniqueConfigFile(config, t.name);
    t.after(() => removeConfigFile(path));
    const result = runCli("--config", path, "--batchSize=2x");
    assert.strictEqual(result.status, 1);
    assert.match(result.stderr, /--batchSize/);
  });

  it("keeps numeric ES targets active alongside --checkNode in loose glob mode", () => {
    const args = ["--checkNode", "22", "--checkFeatures", "--looseGlobMatching"];
    for (const target of ["2020", "11", "es2020"]) {
      const result = runCli(target, "./tests/fixtures/es15.js", ...args);
      assert.strictEqual(result.status, 1, target);
      assert.match(result.stdout, /PromiseWithResolvers/);
    }
  });

  it("checks positional files against the configured Node.js target", (t) => {
    const config = { checkNode: "20.19.4", files: ["tests/fixtures/es5.js"] };
    const path = createUniqueConfigFile(config, t.name);
    t.after(() => removeConfigFile(path));

    const result = runCli("--config", path, "tests/fixtures/es15.js");
    assert.strictEqual(result.status, 1);
    const requirement = /PromiseWithResolvers \(nodejs 20\.19\.4 requires 22\.0\.0\)/;
    assert.match(result.stdout, requirement, result.stderr);
  });

  it("preserves configured TypeScript support for positional files", nodeStripOptions, (t) => {
    const config = { checkNode: "22", typescript: true, module: true };
    const path = createUniqueConfigFile(config, t.name);
    t.after(() => removeConfigFile(path));

    const result = runCli("--config", path, "tests/fixtures/ts-simple-types.ts");
    assert.strictEqual(result.status, 0, result.stdout || result.stderr);
  });

  it("names the failing Node.js release in quiet mode", () => {
    const result = runCli("--checkNode", "18.20.8", "./tests/fixtures/es14.js", "--quiet");
    assert.strictEqual(result.status, 1);
    assert.match(result.stderr, /Node\.js 18\.20\.8 check failed/);
  });

  it("names only the failing target in quiet mode", () => {
    const args = ["--checkNode", "22", "./tests/fixtures/es15.js", "--checkFeatures"];
    const nodeOnly = runCli(...args, "--quiet");
    assert.strictEqual(nodeOnly.status, 0, nodeOnly.stderr);

    const edition = runCli("es2023", ...args, "--quiet");
    assert.strictEqual(edition.status, 1);
    assert.match(edition.stderr, /Affected targets: ES2023\./);

    const combined = runCli(...args, "--checkBrowser", "--browserslistQuery=chrome 118", "--quiet");
    assert.strictEqual(combined.status, 1);
    assert.match(combined.stderr, /error: .*chrome 118/);
    assert.doesNotMatch(combined.stderr, /node\.?js/i);
  });

  it("lists each affected target once across files and features", () => {
    const files = ["./tests/fixtures/es14.js", "./tests/fixtures/es15.js"];
    const query = "--browserslistQuery=chrome 108, firefox 110";
    const args = ["--checkNode", "22", "--checkFeatures", "--checkBrowser", query, "--quiet"];
    const result = runCli(...args, ...files);
    assert.strictEqual(result.status, 1);
    assert.match(result.stderr, /2 files/);
    assert.strictEqual(result.stderr.match(/chrome 108/g)?.length, 1);
    assert.strictEqual(result.stderr.match(/firefox 110/g)?.length, 1);
  });

  it("disables an inherited checkBrowser target for configured and positional files", (t) => {
    const file = "./tests/fixtures/es15.js";
    const config = { ecmaVersion: "checkBrowser", browserslistQuery: "chrome 118", files: [file] };
    const path = createUniqueConfigFile(config, t.name);
    t.after(() => removeConfigFile(path));
    const args = ["--config", path, "--checkFeatures", "--checkNode", "22"];
    const combined = runCli(...args);
    assert.strictEqual(combined.status, 1);
    assert.match(combined.stdout, /PromiseWithResolvers.*chrome 118 requires 119/);

    const noTarget = runCli("--config", path, "--checkBrowser=false");
    assert.strictEqual(noTarget.status, 1);
    assert.match(noTarget.stderr, /No ecmaScript version, checkBrowser or checkNode/);

    for (const files of [[], [file]]) {
      const nodeOnly = runCli(...args, "--checkBrowser=false", ...files);
      assert.strictEqual(nodeOnly.status, 0, nodeOnly.stderr);
      assert.match(nodeOnly.stdout, /All files are Node\.js 22\./);
    }
  });

  it("keeps an inherited ES edition when only browser checks are disabled", () => {
    const config = { ecmaVersion: "es5", checkBrowser: true };
    const result = buildConfig(undefined, undefined, { checkBrowser: false }, config);
    assert.strictEqual(result.ecmaVersion, "es5");
    assert.strictEqual(result.checkBrowser, false);
  });

  it("keeps module and polyfill settings when CLI arguments override files", () => {
    const base = {
      module: true,
      checkFeatures: true,
      checkForPolyfills: true,
      ignorePolyfillable: "core-js",
    };
    const config = buildConfig("es2022", ["bundle.js"], {}, base);
    Object.entries(base).forEach(([key, value]) => assert.strictEqual(config[key], value, key));
  });

  it("applies CLI browser overrides when files come from configuration", () => {
    const base = {
      checkBrowser: false,
      browserslistQuery: "chrome 119",
      browserslistPath: "default.browserslistrc",
      browserslistEnv: "development",
    };
    const options = {
      checkBrowser: true,
      browserslistQuery: "chrome 118",
      browserslistPath: "custom.browserslistrc",
      browserslistEnv: "production",
    };
    const result = resolveFeatureOptions(options, base);
    Object.entries(options).forEach(([key, value]) => assert.strictEqual(result[key], value, key));
  });

  it("keeps an explicit ES target from inheriting a browser check", () => {
    const base = { checkBrowser: true, files: ["bundle.js"] };
    const result = buildConfig("es2022", [], { checkNode: "22" }, base);
    assert.strictEqual(result.ecmaVersion, "es2022");
    assert.strictEqual(result.checkNode, "22");
    assert.strictEqual(result.checkBrowser, false);
  });

  it("buildConfig() retains the browser check when adding a Node target", () => {
    const base = { checkBrowser: true, browserslistQuery: "chrome 120" };
    const result = buildConfig(undefined, ["bundle.js"], { checkNode: "22" }, base);
    assert.strictEqual(result.checkNode, "22");
    assert.strictEqual(result.checkBrowser, true);
    assert.strictEqual(result.browserslistQuery, base.browserslistQuery);
  });

  it("parseArgs() consumes the Node version and leaves the glob positional", () => {
    const args = ["node", "es-check", "--checkNode", "22", "./dist/**/*.js"];
    const { options, positional } = parseArgs(args);
    assert.strictEqual(options.checkNode, "22");
    assert.deepStrictEqual(positional, ["./dist/**/*.js"]);
  });

  it("buildConfig() should build config with ecmaVersion", () => {
    const baseConfig = {};
    const options = {};
    const result = buildConfig("es5", [], options, baseConfig);

    assert.strictEqual(result.ecmaVersion, "es5");
  });

  it("buildConfig() should build config with files from argument", () => {
    const baseConfig = {};
    const options = {};
    const result = buildConfig("es5", ["file1.js", "file2.js"], options, baseConfig);

    assert.deepStrictEqual(result.files, ["file1.js", "file2.js"]);
  });

  it("buildConfig() should build config with files from option", () => {
    const baseConfig = {};
    const options = { files: "file1.js,file2.js" };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.deepStrictEqual(result.files, ["file1.js", "file2.js"]);
  });

  it("buildConfig() should prefer files argument over option", () => {
    const baseConfig = {};
    const options = { files: "file3.js" };
    const result = buildConfig("es5", ["file1.js", "file2.js"], options, baseConfig);

    assert.deepStrictEqual(result.files, ["file1.js", "file2.js"]);
  });

  it("buildConfig() should parse not option as comma-separated", () => {
    const baseConfig = {};
    const options = { not: "vendor,node_modules" };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.deepStrictEqual(result.not, ["vendor", "node_modules"]);
  });

  it("buildConfig() should trim whitespace from not option", () => {
    const baseConfig = {};
    const options = { not: " vendor , node_modules " };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.deepStrictEqual(result.not, ["vendor", "node_modules"]);
  });

  it("buildConfig() should pass through boolean options", () => {
    const options = {
      module: true,
      allowHashBang: true,
      checkFeatures: true,
    };
    const result = buildConfig("es5", [], options, {});

    assert.strictEqual(result.module, true);
    assert.strictEqual(result.allowHashBang, true);
    assert.strictEqual(result.checkFeatures, true);
  });

  it("buildConfig() should handle allow-hash-bang kebab-case option", () => {
    const result = buildConfig("es5", [], { "allow-hash-bang": true }, {});

    assert.strictEqual(result.allowHashBang, true);
  });

  it("buildConfig() should inherit from baseConfig", () => {
    const baseConfig = { cache: true, batchSize: 5 };
    const options = {};
    const result = buildConfig("es5", [], options, baseConfig);

    assert.strictEqual(result.cache, true);
    assert.strictEqual(result.batchSize, 5);
  });

  it("buildConfig() should override baseConfig with options", () => {
    const baseConfig = { module: true, ignore: "Feature1" };
    const options = { module: false, ignore: "Feature2" };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.strictEqual(result.module, false);
    assert.strictEqual(result.ignore, "Feature2");
  });

  it("buildConfig() should handle ignore-file kebab-case option", () => {
    const result = buildConfig("es5", [], { "ignore-file": ".ignore.json" }, {});

    assert.strictEqual(result.ignoreFile, ".ignore.json");
  });

  it("buildConfig() should pass through string and numeric options", () => {
    const result = buildConfig(
      "es5",
      [],
      {
        allowList: "const,let",
        batchSize: 10,
      },
      {},
    );

    assert.strictEqual(result.allowList, "const,let");
    assert.strictEqual(result.batchSize, 10);
  });

  it("buildConfig() should handle noCache option", () => {
    const result = buildConfig("es5", [], { noCache: true }, { cache: true });

    assert.strictEqual(result.cache, false);
  });

  it("buildConfig() should filter empty strings from files", () => {
    const baseConfig = {};
    const options = { files: "file1.js,,file2.js," };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.deepStrictEqual(result.files, ["file1.js", "file2.js"]);
  });

  it("buildConfig() should filter empty strings from not", () => {
    const baseConfig = {};
    const options = { not: "vendor,,node_modules," };
    const result = buildConfig("es5", [], options, baseConfig);

    assert.deepStrictEqual(result.not, ["vendor", "node_modules"]);
  });
});

describe("Shell completion", () => {
  it("defaults to Bash and accepts Zsh explicitly", () => {
    const bash = runCli("completion");
    const zsh = runCli("completion", "zsh");
    assert.strictEqual(bash.status, 0, bash.stderr);
    assert.match(bash.stdout, /complete -F _es_check_completion es-check/);
    assert.strictEqual(zsh.status, 0, zsh.stderr);
    assert.match(zsh.stdout, /#compdef es-check/);
  });

  it("reports supported shells on stderr for an unknown shell", () => {
    assert.strictEqual(getCompletionScript("fish", [], []), null);
    const { status, stderr } = runCli("completion", "fish");
    assert.strictEqual(status, 1);
    assert.match(stderr, /Shell "fish" not supported.*bash, zsh/);
  });

  it("generateBashCompletion() should generate bash completion script", () => {
    const result = generateBashCompletion(
      "es-check",
      ["completion", "help"],
      ["version", "module", "light"],
    );

    assert(typeof result === "string");
    assert(result.includes("_es_check_completion"));
    assert(result.includes("completion help"));
    assert(result.includes("--version --module --light"));
    assert(result.includes("complete -F _es_check_completion es-check"));
  });

  it("generateBashCompletion() should handle command names with dashes", () => {
    const result = generateBashCompletion("my-tool", ["test"], ["flag"]);

    assert(result.includes("_my_tool_completion"));
    assert(result.includes("complete -F _my_tool_completion my-tool"));
  });

  it("generateBashCompletion() should include ES versions in completion", () => {
    const result = generateBashCompletion("es-check", [], []);

    assert(result.includes("es3 es5 es6 es2015"));
    assert(result.includes("es2025"));
    assert(result.includes("es2026"));
  });

  it("generateZshCompletion() should generate zsh completion script", () => {
    const result = generateZshCompletion(
      "es-check",
      ["completion", "help"],
      ["version", "module", "light"],
    );

    assert(typeof result === "string");
    assert(result.includes("#compdef es-check"));
    assert(result.includes("_es_check"));
    assert(result.includes('"completion:Command description"'));
    assert(result.includes('"--version[Option description]"'));
  });

  it("generateZshCompletion() should handle command names with dashes", () => {
    const result = generateZshCompletion("my-tool", ["test"], ["flag"]);

    assert(result.includes("#compdef my-tool"));
    assert(result.includes("_my_tool"));
  });

  it("generateZshCompletion() should include ES versions with descriptions", () => {
    const result = generateZshCompletion("es-check", [], []);

    assert(result.includes('"es3:ECMAScript 3"'));
    assert(result.includes('"es5:ECMAScript 5"'));
    assert(result.includes('"es2025:ECMAScript 2025"'));
    assert(result.includes('"es2026:ECMAScript 2026"'));
  });
});

describe("CLI arguments", () => {
  it("parseArgs() should parse positional arguments", () => {
    const argv = ["node", "script.js", "es5", "file1.js", "file2.js"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es5", "file1.js", "file2.js"]);
    assert.deepStrictEqual(result.options, {});
  });

  it("parseArgs() should parse long options with equals", () => {
    const argv = ["node", "script.js", "--module", "--config=custom.json"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      module: true,
      config: "custom.json",
    });
  });

  it("parseArgs() should parse long options with space", () => {
    const argv = ["node", "script.js", "--config", "custom.json", "--module"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      config: "custom.json",
      module: true,
    });
  });

  it("parseArgs() should parse short options", () => {
    const argv = ["node", "script.js", "-v", "-h"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      v: true,
      h: true,
    });
  });

  it("parseArgs() should parse combined short options", () => {
    const argv = ["node", "script.js", "-vh"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      v: true,
      h: true,
    });
  });

  it("parseArgs() should parse short option with value", () => {
    const argv = ["node", "script.js", "-v", "debug"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      v: "debug",
    });
  });

  it("parseArgs() should handle mixed positional and options", () => {
    const argv = ["node", "script.js", "es5", "file.js", "--module", "--not", "vendor"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es5", "file.js"]);
    assert.deepStrictEqual(result.options, {
      module: true,
      not: "vendor",
    });
  });

  it("parseArgs() should handle options with equals containing equals", () => {
    const argv = ["node", "script.js", "--browserslistQuery=last 2 versions, > 1%"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.options, {
      browserslistQuery: "last 2 versions, > 1%",
    });
  });

  it("parseArgs() should handle empty argv", () => {
    const argv = ["node", "script.js"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, []);
    assert.deepStrictEqual(result.options, {});
  });

  it("parseArgs() should handle boolean flags at end", () => {
    const argv = ["node", "script.js", "es5", "--verbose"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es5"]);
    assert.deepStrictEqual(result.options, {
      verbose: true,
    });
  });

  it("parseArgs() should not consume next argument for boolean flags", () => {
    const argv = ["node", "script.js", "--module", "es2022", "dist/**/*.js", "--checkFeatures"];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es2022", "dist/**/*.js"]);
    assert.deepStrictEqual(result.options, {
      module: true,
      checkFeatures: true,
    });
  });

  it("parseArgs() should handle multiple boolean flags with positional args", () => {
    const argv = [
      "node",
      "script.js",
      "--light",
      "--module",
      "es2020",
      "src/**/*.js",
      "--checkFeatures",
      "--verbose",
    ];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es2020", "src/**/*.js"]);
    assert.deepStrictEqual(result.options, {
      light: true,
      module: true,
      checkFeatures: true,
      verbose: true,
    });
  });

  it("parseArgs() should handle boolean flags before value-taking options", () => {
    const argv = [
      "node",
      "script.js",
      "--module",
      "es2022",
      "dist/*.js",
      "--not",
      "vendor",
      "--checkFeatures",
    ];
    const result = parseArgs(argv);

    assert.deepStrictEqual(result.positional, ["es2022", "dist/*.js"]);
    assert.deepStrictEqual(result.options, {
      module: true,
      not: "vendor",
      checkFeatures: true,
    });
  });

  it("prints the package version without requiring files", () => {
    const { status, stdout } = runCli("--version");
    assert.strictEqual(status, 0);
    assert.strictEqual(stdout, version + "\n");
  });

  it("prints help without requiring files", () => {
    const { status, stdout } = runCli("--help");
    assert.strictEqual(status, 0);
    assert(stdout.includes(`ES Check v${version}`));
    assert(stdout.includes("USAGE"));
    assert(stdout.includes("OPTIONS"));
    assert(stdout.includes("EXAMPLES"));
  });

  it("rejects positional files combined with --files", () => {
    const { status, stderr } = runCli("es5", "a.js", "--files=b.js");
    assert.strictEqual(status, 1);
    assert.match(stderr, /Cannot pass in both .* and --files/);
  });

  it("distinguishes an empty configuration list from a missing config file", (t) => {
    const path = createUniqueConfigFile([], t.name);
    t.after(() => removeConfigFile(path));
    const empty = runCli("--config", path);
    assert.strictEqual(empty.status, 1);
    assert.match(empty.stderr, /No configuration found/);
    const missing = runCli("--config", path + ".missing");
    assert.strictEqual(missing.status, 1);
    assert.match(missing.stderr, /Error loading config: .*ENOENT/);
  });
});
