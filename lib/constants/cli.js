const BOOLEAN_FLAGS = new Set([
  "module",
  "allowHashBang",
  "allow-hash-bang",
  "typescript",
  "ts",
  "noColor",
  "no-color",
  "verbose",
  "quiet",
  "silent",
  "looseGlobMatching",
  "checkFeatures",
  "checkForPolyfills",
  "checkBrowser",
  "noCache",
  "light",
  "help",
  "version",
]);

const SUPPORTED_SHELLS = ["bash", "zsh"];
const COMPLETION_COMMANDS = ["completion"];

const COMPLETION_OPTIONS = [
  "version",
  "help",
  "module",
  "light",
  "allowHashBang",
  "files",
  "not",
  "noColor",
  "verbose",
  "quiet",
  "silent",
  "looseGlobMatching",
  "checkFeatures",
  "checkForPolyfills",
  "ignore",
  "ignoreFile",
  "allowList",
  "checkBrowser",
  "checkNode",
  "browserslistQuery",
  "browserslistPath",
  "browserslistEnv",
  "config",
  "batchSize",
  "noCache",
  "typescript",
  "ts",
];

const HELP = `
ES Check v%s - Check JavaScript compatibility with ECMAScript, browsers and Node.js

USAGE:
  es-check <ecmaVersion> [files...]
  es-check --checkNode <node-version> [files...]
  es-check completion [shell]

ARGUMENTS:
  ecmaVersion    ES version to check (es3, es5, es6, es2015-es2027, or checkBrowser)
  files          Glob patterns of files to check

OPTIONS:
  -V, --version                    Output version number
  -h, --help                       Display help
  --module                         Use ES modules
  --light                          Fast checking using pattern matching only
  --allowHashBang                  Treat #! as comment
  --typescript, -ts                Enable TypeScript file support
  --files <files>                  Files to check (comma-separated)
  --not <files>                    Files/folders to skip (comma-separated)
  --noColor                        Disable colors
  -v, --verbose                    Verbose mode (debug messages)
  --quiet                          Quiet mode (warnings and errors only)
  --silent                         Silent mode (no output)
  --looseGlobMatching              Don't fail if no files found
  --checkFeatures                  Check for ES version specific features
  --checkForPolyfills              Consider polyfills when checking features
  --ignorePolyfillable [library]   Ignore polyfillable features (optionally specify library: core-js)
  --ignore <features>              Features to ignore (comma-separated)
  --ignoreFile <path>              JSON file with features to ignore
  --allowList <features>           Features to allow (comma-separated)
  --checkBrowser                   Use browserslist config for ES version
  --checkNode <node-version>       Check syntax and built-ins against a Node.js release
  --browserslistQuery <query>      Custom browserslist query
  --browserslistPath <path>        Custom browserslist config path
  --browserslistEnv <env>          Browserslist environment (default: production)
  --config <path>                  Custom config file path
  --batchSize <number>             Files to process concurrently (0=unlimited)
  --noCache                        Disable file caching

EXAMPLES:
  es-check es5 './dist/**/*.js'
  es-check es6 './src/*.js' --module
  es-check es2020 './build/**/*.js' --checkFeatures
  es-check es2017 './dist/*.js' --checkFeatures --ignorePolyfillable=core-js
  es-check checkBrowser './dist/*.js' --browserslistQuery="last 2 versions"
  es-check --checkNode 22 './dist/**/*.js'
  es-check es5 './dist/*.js' --not=./dist/vendor,./dist/legacy
  es-check es5 './src/**/*.{js,ts}' --typescript
  es-check es2020 './src/**/*.ts' --module -ts

COMPLETION:
  es-check completion          Generate bash completion
  es-check completion zsh      Generate zsh completion
`;

const BASH_COMPLETION = `
# es-check bash completion script
# Install by adding to ~/.bashrc:
# source /path/to/es-check-completion.bash

_%s_completion() {
  local cur prev opts cmds
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  cmds="%s"
  opts="%s"
  es_versions="%s"

  case "$prev" in
    %s)
      COMPREPLY=( $(compgen -W "$es_versions $cmds $opts" -- "$cur") )
      return 0
      ;;
    completion)
      COMPREPLY=( $(compgen -W "bash zsh" -- "$cur") )
      return 0
      ;;
    *)
      if [[ "$cur" == -* ]]; then
        COMPREPLY=( $(compgen -W "$opts" -- "$cur") )
      else
        COMPREPLY=( $(compgen -f -- "$cur") )
      fi
      return 0
      ;;
  esac
}

complete -F _%s_completion %s
`;

const ZSH_COMPLETION = `
#compdef %s

_%s() {
  local -a commands options es_versions

  es_versions=(
    %s
  )

  commands=(
    %s
  )

  options=(
    %s
  )

  _arguments -C \\
    "1: :{_describe 'es version or command' es_versions commands}" \\
    "*::arg:->args" \\
    $options && return 0

  case $state in
    args)
      _files
      ;;
  esac
}

_%s "$@"
`;

module.exports = {
  HELP,
  BASH_COMPLETION,
  ZSH_COMPLETION,
  BOOLEAN_FLAGS,
  SUPPORTED_SHELLS,
  COMPLETION_COMMANDS,
  COMPLETION_OPTIONS,
};
