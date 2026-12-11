# Phase 5.5: Perl Grammar — Blocked

> **RESOLVED (2026-12-11):** Perl shipped as the 13th language (commit `09f1215`) via ESM grammar preload (`ESM_GRAMMAR_IDS` + top-level-await preload, golden-master tested with 7 facts). This document is kept as a historical record of the blocker and its analysis.

## Status
Perl grammar support was attempted but blocked by tree-sitter-perl runtime issues.

## Issue
tree-sitter-perl 2.1.2 has a runtime binding error when parsing Perl code:
```
TypeError: Cannot read properties of undefined (reading '395')
  at unmarshalNode (tree-sitter/index.js:799:35)
```

This occurs during AST traversal, not during grammar loading. The grammar loads successfully, but the parser fails when accessing node types.

## Root Cause
Likely a version incompatibility between tree-sitter (0.25.1) and tree-sitter-perl (2.1.2), or a bug in the tree-sitter-perl binding itself.

## Attempted Solutions
1. **Query fixes**: Updated `queries/perl.scm` to use correct node types (`subroutine` instead of `function_definition`)
2. **ESM pre-loading**: Implemented async pre-loading mechanism to handle top-level await
3. **Binding inspection**: Verified the grammar object is correctly loaded

All attempts failed to resolve the runtime parsing error.

## Resolution
Perl support deferred until tree-sitter-perl binding is fixed upstream or a compatible version is found.

## Files Modified
- `packages/core/src/facts/languages.ts`: Removed "perl" from LanguageId type and LANGUAGE_REGISTRY
- `packages/core/src/facts/__tests__/languages.test.ts`: Kept "11 languages" test (7 v1 + 4 Phase 5)
- `packages/core/queries/perl.scm`: Kept for future use (queries are correct)
- `packages/core/src/facts/__tests__/fixtures/langs/sample.pl`: Kept for future use

## Next Steps
- Monitor tree-sitter-perl upstream for binding fixes
- Re-attempt integration when compatible version is available