# Contributing to ES Check

## Development setup

Install and activate [mise](https://mise.jdx.dev/getting-started.html) in your shell.
Run these commands from the repository root. The first installs Node.js 26, pnpm,
and the linters listed in [`mise.toml`](../mise.toml).

```sh
mise install
pnpm install --frozen-lockfile
pnpm lint
pnpm test
```

## Feature detection limits

Match built-ins directly in the AST or through one `const` declaration in the same scope. Skip ambiguous calls. A method name alone isn't enough.

Do not infer types, follow aliases, track reassignments, or analyze control flow.
