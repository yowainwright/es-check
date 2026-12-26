# Contributing to ES Check

## Feature detection limits

Match built-ins directly in the AST or through one `const` declaration in the same scope. Skip ambiguous calls. A method name alone isn't enough.

Do not infer types, follow aliases, track reassignments, or analyze control flow.
