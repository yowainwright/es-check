# Agent Rules

es-check checks JavaScript syntax and features against requested ECMAScript versions and target browsers. Prefer AST checks over string matching. Anything custom should be evidence-backed with source links.

Less is more.

- Do not create files or directories before checking whether they already exist.
- Do not stage, commit, push, deploy, publish, or write GitHub comments unless explicitly asked.
- Keep architecture notes in `tmp/*.md` aligned before commit-ready work.
- Keep local agent settings local. Do not commit provider-specific config directories.
- No new dependencies unless explicitly approved.
- No snowflakes. All code should follow a clear pattern from the established tools we use.

## Communication Style

- Teach before acting: give a small amount of context with cited evidence.
- Be terse. No preamble, request-parroting, sign-offs, or obvious next steps.
- State uncertainty plainly. Do not fake confidence.
- Before editing, name the exact source, file, tool, API, or pattern being used.
- Do not execute ahead of the user when the request is review, planning, or discussion.
- If the default path is unclear, ask one precise question instead of listing options.
- If the user pushes back, use a short grill: 2 focused questions max.

## Feature Detection Limits

- Match built-ins directly in the Acorn AST. For a variable, inspect at most one `const` initializer in the same lexical scope. If the built-in is still ambiguous, skip the match.
- Do not use type inference or control-flow analysis. Stop at aliases, mutable bindings, reassignments, user-defined function calls, and function boundaries.
- Do not guess from variable names or argument values. A `typeof` probe does not exempt a call inside the guard from target checks.
- Never flag a custom method just because it shares a name with a built-in.

## Core Defaults

- Use `acorn` AST traversal for syntax and feature detection.
- Reuse existing parser, detector, and constants patterns under `lib/`.
- Base feature support on TC39 specifications, MDN browser-compat-data, and core-js-compat. Use the existing generators under `scripts/generate/`.
- Add focused unit tests for every detector behavior change, then run `pnpm test` for release-grade validation.
- Run `pnpm lint:session` before finishing a session that changed code. Fix blocking findings in scope, then rerun the command. Report any remaining failures.
- Pre-commit and CI use `pnpm lint`, where warnings are advisory. Use the published `oxlint-plugin-legibility` rules. Do not copy plugin implementations into this repository.
- Keep functions small, flat, and single-purpose. Hoist branch conditions into named booleans.
- [Oxlint](.oxlintrc.json) treats complexity as an error in application code. Keep cyclomatic complexity at 8 or less and functions at 30 lines or fewer, excluding blank lines and comments. Limit control-flow nesting, callback nesting and array chains to two levels each.
- Use at most four parameters and six properties per destructured parameter. Prefer guard clauses. Remove repeated work before extracting helpers. Avoid wrappers that only forward arguments.

## Structure Checks

- At 500 lines, review runtime files in `lib/` for duplication and responsibilities that are hard to follow. File length alone never requires a split. Keep related code together when that makes it easier to understand.
- The [Oxlint line check](.oxlintrc.lines.json) warns at 500 lines and above, including in `pnpm lint:session`. It never blocks a change. Data tables in `lib/constants/` and unit tests in `tests/unit/` are exempt.
- Use the paths listed in `fs-lint.json`. Keep constants in `lib/constants/` as data and exports. Put behavior in its owning module.
- Keep the CommonJS and ESM API at `lib/index.js`. Keep configuration, Browserslist and Node target resolution, and check execution in `lib/manager/index.js`.
- Keep parsing in `lib/parser/index.js`, source maps in `lib/sourcemap/index.js`, and file, cache and logging helpers in `lib/utils.js`.
- Put each edition's feature table in `lib/constants/es/<year>/index.js` and export the combined catalogue from `lib/constants/es/index.js`.
- Keep generated browser-support data in `lib/constants/browserslist/support/index.js`.
- Keep browser generator inputs in `lib/constants/browserslist/constants.js` as literal data declarations and exports.
- Keep polyfill mappings, patterns, and feature-set constants together in `lib/constants/polyfills.js`.
- Keep shared constants and exports in `lib/constants/index.js`.
- Keep CLI argument parsing and command flow in `lib/cli/index.js` and CLI data in `lib/constants/cli.js`.
- Keep AST lookup tables in `lib/constants/ast.js`. In `lib/detector/index.js`, check targets, polyfills, installed properties and resource declarations. Keep shared AST and scope helpers in `lib/detector/utils.js`.
- Keep feature traversal in `lib/features/index.js` and feature matching in `lib/features/utils.js`.
- Mirror source paths in `tests/unit/`, using `index.test.js` for each source `index.js`.
- Do not nest `describe` blocks. Keep suites at one level and name each suite for the behavior it tests.
- Before adding or renaming a path, run `fs-lint check -- <path>`.
- Run `src-lint check lib --strict` for import boundaries, and `struct-lint --profile ci <changed-source-files>` for declaration order. Resolve findings in scope and report any that need a separate change.

## Stop Conditions

- Before editing, name the exact default tool/API/pattern being used.
- If you cannot name it, do not edit.
- Ask: "I'm at `<file/module>`, implementing `<specific behavior>`. Which `<specific default parser/detector/constant/test pattern>` should I use?"
- Ask one buffer question only after the default path is exhausted.
- Do not invent wrappers, one-off controls, bespoke CSS, or new architecture.
