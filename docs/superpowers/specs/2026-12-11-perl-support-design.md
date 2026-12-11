# Perl Language Support — Design

Date: 2026-12-11 · Status: approved by user in chat (approach picked from 3 options; "可以，把 perl 接通")
Supersedes: `docs/phase-5.5-perl-blocked.md` (Phase 5.5 block record — kept as history)

## Goal

Make wagui's fact extractor support Perl source files (`.pl` `.pm`) so `scanRepo`
extracts subroutines, package declarations, and `use` imports from Perl repos
instead of skipping them. This is the 13th language.

## Problem (what Phase 5.5 hit, and what actually remains)

Phase 5.5 recorded `TypeError: Cannot read properties of undefined (reading '395')
at unmarshalNode (tree-sitter/index.js:799:35)` during AST traversal and blocked
perl. **Re-verified 2026-12-11: that error does not reproduce** — parsing works
with the installed `tree-sitter-perl@2.1.2` + `tree-sitter@0.25.1` on Node 22.

The one real blocker: tree-sitter-perl 2.x's Node binding is **ESM with a
top-level await**, so `require()` always throws `ERR_REQUIRE_ASYNC_MODULE` (same
on 2.1.3 — upgrading does not fix it). wagui's `loadGrammar`
(`packages/core/src/facts/languages.ts`) loads grammar packages synchronously via
`createRequire`.

## Environment facts (verified 2026-12-11, spikes in packages/core)

- `await import("tree-sitter-perl")` → module keys `['default']`; `default` is
  the grammar object; parses cleanly, no `unmarshalNode` error.
- `require("tree-sitter-perl")` → `ERR_REQUIRE_ASYNC_MODULE` on 2.1.2 **and** 2.1.3.
- `loadGrammar` checks `grammarCache` first → an async preload that fills the
  cache makes the whole sync extraction path work unchanged.
- Live CST (tree-sitter-perl 2.1.2) for representative code:
  - `sub new { }` → `subroutine_declaration_statement name: (bareword)`
  - `sub Bio::Seq::format_now { }` → name is a scoped `bareword` ✓
  - `sub with_proto ($$) { }` → still `subroutine_declaration_statement` + bareword name ✓
  - `sub bare;` (prototype-only declaration) → captured the same way (accepted)
  - `my $cb = sub { }` → `anonymous_subroutine_expression` — NOT captured (v1 scope: named subs only)
  - `package Bio::Seq;` → `package_statement name: (package)`
  - `use POSIX qw(strftime);` → `use_statement module: (package)`
- Query patterns verified against the live CST (field-anchored, single-token
  captures — verilog precedent for name-line digest anchoring):
  ```scheme
  (subroutine_declaration_statement name: (bareword) @fn)
  (package_statement name: (package) @package)
  (use_statement module: (package) @include)
  (class_statement) @class
  ```
  `(class_statement)` is kept from the old perl.scm: the node type exists in the
  grammar (query compiles) but does not occur in ordinary Perl code — harmless.
- Captured nodes are `bareword`/`package` tokens: they have **no `name` field**,
  so `factName` needs an additive branch returning `node.text` for those types
  (otherwise facts fall back to `bareword@<line>` names).
- `tsconfig.base.json`: `target ES2022`, `module NodeNext` → **top-level await is
  allowed**; `packages/core/dist` is git-ignored.
- `SAMPLES` in `languages.test.ts` is typed `Record<LanguageId, string>` — adding
  `"perl"` to `LanguageId` breaks compilation until `SAMPLES` gains a perl entry
  (same TDD forcing function as verilog).
- Fixture `fixtures/langs/sample.pl` already exists (shebang + `sub hello`) →
  satisfies the SAMPLES `≥1 fact` tests as-is.
- Package manager: pnpm@12.26.0; test command `cd packages/core && pnpm test`.

## Decisions (locked)

1. **Preload via top-level await in `languages.ts`** (option 1 of the three
   presented to the user). Exported `preloadGrammars(ids?)` fills `grammarCache`
   with dynamically imported grammars; the module ends with `await
   preloadGrammars()`. Chosen over making `loadGrammar`/`extractFacts`/`scanRepo`
   async because: zero public-API change, every call site benefits automatically
   (`scanRepo`, `wg-check-drift.ts`, `spike/scripts/extract.ts`, all tests), and
   `loadGrammar` already consults `grammarCache` first.
   `ESM_GRAMMAR_IDS: LanguageId[] = ["perl"]` marks grammars that cannot be
   `require`d; preload is fail-fast — a descriptive `Error` if the import fails
   (silent degradation is exactly what made Phase 5.5 confusing).
2. **Field-anchored query captures** (above) — single-token captures pin facts to
   the name line (`startLine == endLine`), consistent with the verilog precedent
   and C-family citation anchoring.
3. **Registry**: `perl` id, extensions `.pl` `.pm`, grammar `tree-sitter-perl`,
   `query: loadQuery("perl")` (file already exists; rewritten per decision 2).
   `.t` test files are out of scope for v1.
4. **`factName`** gains one additive branch: `bareword`/`package` node types
   return `node.text`. **`CAPTURE_KIND`** gains `package: "block"`.
5. **Golden master** same discipline as rust/bash/php/ruby/verilog: fixture
   `golden-perl.pl`, generator `golden-perl.ts`, `golden/perl.json`, and `"perl"`
   added to `GOLDEN_LANGUAGES`.
6. **Docs**: README language count 12 → 13 (+ Perl) and a changelog line.

## Out of scope (v1)

- Anonymous/code-reference subs (`my $cb = sub { }`).
- Variable/constant extraction (`our $VERSION`, `my @x`).
- `.t` test-file extension, POD documentation blocks.
- Method dispatch fact extraction.

## Risks

- **TLA import cost**: every importer of `languages.ts` now pays one
  `import("tree-sitter-perl")` at module evaluation (small, one-time).
- **Fail-fast blast radius**: if the perl package is broken/missing, importing
  `languages.ts` throws. Accepted: `tree-sitter-perl` is a hard dependency in
  `packages/core/package.json`, and a clear error beats silently skipped files.
