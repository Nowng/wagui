# Perl Language Support — Implementation Plan

Date: 2026-12-11 · Spec: `docs/superpowers/specs/2026-12-11-perl-support-design.md` (approved 2026-12-11, user chat)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (this session) or superpowers:subagent-driven-development (parallel dispatch) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

## Goal

Make wagui's fact extractor support Perl source files (`.pl` `.pm`) — the 13th
language — via an ESM grammar preload (top-level await) so the sync extraction
path keeps working, with field-anchored query captures and golden-master coverage.

## Environment facts (verified 2026-12-11 — see design doc for full spike log)

- `tree-sitter-perl@2.1.2` (already a dependency) parses fine via `import()`;
  `require()` always throws `ERR_REQUIRE_ASYNC_MODULE` (ESM + top-level await; same on 2.1.3).
- `loadGrammar` checks `grammarCache` first → async preload fills it; zero API change.
- Query patterns verified against live CST:
  `(subroutine_declaration_statement name: (bareword) @fn)`,
  `(package_statement name: (package) @package)`,
  `(use_statement module: (package) @include)`, `(class_statement) @class`.
- Captured `bareword`/`package` nodes have no `name` field → `factName` needs an
  additive branch returning `node.text`.
- `tsconfig.base.json`: ES2022 + NodeNext → top-level await allowed. `dist` is git-ignored.
- `SAMPLES: Record<LanguageId, string>` in `languages.test.ts` is the TDD forcing
  function — do not work around it.
- `fixtures/langs/sample.pl` exists (shebang + `sub hello`) → satisfies SAMPLES tests.
- Golden convention: generator `fixtures/langs/golden-<lang>.ts` (repoRoot =
  parent of wagui, 8 levels up), golden JSON in `fixtures/langs/golden/`.
- Tests: `cd packages/core && pnpm test` (vitest run). Root: `pnpm -r test`.

## Decisions (locked at design time)

1. Preload via TLA + exported `preloadGrammars(ids?)`; `ESM_GRAMMAR_IDS = ["perl"]`; fail-fast descriptive Error.
2. Field-anchored single-token captures (name-line digest anchoring, verilog precedent).
3. Registry: `perl`, extensions `.pl` `.pm`; `.t` out of scope.
4. `factName` += `bareword`/`package` → `node.text`; `CAPTURE_KIND` += `package: "block"`.
5. Golden master: `golden-perl.pl` + generator + `golden/perl.json` + `GOLDEN_LANGUAGES` += `"perl"`.
6. README: 12 → 13 languages (+ Perl) and changelog line.

## File structure

| File | Action | Responsibility |
|---|---|---|
| `packages/core/src/facts/__tests__/languages.test.ts` | Modify | SAMPLES += perl; count 12→13; extension assertions |
| `packages/core/src/facts/queries/perl.scm` | Modify | 4 verified capture patterns |
| `packages/core/src/facts/languages.ts` | Modify | `LanguageId` += perl; registry entry; `ESM_GRAMMAR_IDS` + `preloadGrammars` + TLA; `factName` += 1 branch; `CAPTURE_KIND` += package |
| `packages/core/src/facts/__tests__/fixtures/langs/golden-perl.pl` | Create | golden fixture |
| `packages/core/src/facts/__tests__/fixtures/langs/golden-perl.ts` | Create | golden JSON generator (tsx) |
| `packages/core/src/facts/__tests__/fixtures/langs/golden/perl.json` | Create | golden master |
| `packages/core/src/facts/__tests__/golden-master.test.ts` | Modify | `GOLDEN_LANGUAGES` += perl; title |
| `README.md` | Modify | 13 languages (+ Perl); changelog line |

## Global Constraints

- TypeScript strict; no `any`; follow existing `languages.ts` style.
- Every task ends with the full suite green: `cd packages/core && pnpm test`, then commit.
- Do not touch `scan.ts` / `copy-queries.mjs` beyond what the plan lists (none needed).
- Query file and registry entry land in the same commit (`loadQuery` runs at import).

---

### Task 1: Perl extraction (RED → GREEN: tests + preload + registry + query)

**Files:**
- Modify: `packages/core/src/facts/__tests__/languages.test.ts`
- Modify: `packages/core/src/facts/queries/perl.scm`
- Modify: `packages/core/src/facts/languages.ts`

**Interfaces:**
- Produces: `LanguageId` gains `"perl"`; `languagesForFile("script.pl")?.id === "perl"`;
  `preloadGrammars(ids?: LanguageId[]): Promise<void>`; `ESM_GRAMMAR_IDS: LanguageId[]`;
  `extractFacts` works for perl through the cache (no signature changes anywhere).

- [x] **Step 1: Write the failing tests (RED).** In `languages.test.ts`:
  a) uncomment/add SAMPLES entry: `perl: "sample.pl",`
  b) count test → `it("covers 13 languages (7 v1 + 4 Phase 5 + verilog + perl)")` and keep
     the existing `Object.keys(LANGUAGE_REGISTRY).sort()` equality assertion (it will fail: registry has 12).
  c) uncomment the extension assertion and add `.pm`:
  ```ts
  expect(languagesForFile("script.pl")?.id).toBe("perl");
  expect(languagesForFile("Module.pm")?.id).toBe("perl");
  ```
  d) Run `cd packages/core && pnpm test` → expect failures in the perl-related tests. Confirm RED before implementing.

- [x] **Step 2: Implement (GREEN).**
  a) `languages.ts`: remove the BLOCKED comment line; add `| "perl"` to `LanguageId`;
     add registry entry:
     ```ts
     perl: {
       id: "perl",
       extensions: [".pl", ".pm"],
       grammarPackage: "tree-sitter-perl",
       query: loadQuery("perl"),
     },
     ```
  b) `languages.ts`: add after the caches section:
     ```ts
     /** Grammar packages whose Node binding is ESM-with-top-level-await and cannot be `require`d. */
     export const ESM_GRAMMAR_IDS: LanguageId[] = ["perl"];

     /** Fill `grammarCache` for ESM-only grammars via dynamic import (fail-fast on error). */
     export async function preloadGrammars(ids: LanguageId[] = ESM_GRAMMAR_IDS): Promise<void> {
       const ts = require_("tree-sitter") as TSModule;
       for (const id of ids) {
         if (grammarCache.has(id)) continue;
         const spec = LANGUAGE_REGISTRY[id];
         let mod: Record<string, unknown>;
         try {
           mod = (await import(spec.grammarPackage)) as Record<string, unknown>;
         } catch (err) {
           throw new Error(
             `wagui: failed to preload ESM grammar "${spec.grammarPackage}": ${
               err instanceof Error ? err.message : String(err)
             }`,
           );
         }
         const language = spec.grammarExport ? mod[spec.grammarExport] : (mod.default ?? mod);
         grammarCache.set(id, { language, query: new ts.Query(language, spec.query) });
       }
     }

     await preloadGrammars();
     ```
     (top of file needs no new imports; `preloadGrammars` must be defined after
     `grammarCache` and `LANGUAGE_REGISTRY`.)
  c) `languages.ts` `factName`: add before the final identifier fallback:
     ```ts
     // Perl field-anchored captures are the name token itself (bareword/package).
     if (node.type === "bareword" || node.type === "package") return node.text;
     ```
  d) `languages.ts` `CAPTURE_KIND`: add `package: "block",`.
  e) Rewrite `queries/perl.scm`:
     ```scheme
     (subroutine_declaration_statement name: (bareword) @fn)
     (package_statement name: (package) @package)
     (use_statement module: (package) @include)
     (class_statement) @class
     ```
  f) Run `pnpm test` → all green; `pnpm typecheck` → clean.

- [x] **Step 3: Commit.** `git add -A && git commit -m "feat: perl language support (ESM grammar preload, 13th language)"`

---

### Task 2: Golden master for perl

**Files:**
- Create: `packages/core/src/facts/__tests__/fixtures/langs/golden-perl.pl`
- Create: `packages/core/src/facts/__tests__/fixtures/langs/golden-perl.ts`
- Create: `packages/core/src/facts/__tests__/fixtures/langs/golden/perl.json`
- Modify: `packages/core/src/facts/__tests__/golden-master.test.ts`

- [x] **Step 1: Fixture.** `golden-perl.pl` (expected 7 facts: 3 includes, 1 package, 3 subs):
  ```perl
  #!/usr/bin/perl
  use strict;
  use warnings;
  use POSIX qw(strftime);

  package Bio::Seq;

  our $VERSION = "1.0";

  sub new {
      my ($class) = @_;
      return bless {}, $class;
  }

  sub read_label {
      my ($self) = @_;
      return $self->{label};
  }

  sub format_time {
      my @t = localtime();
      return strftime("%Y-%m-%d", @t);
  }

  1;
  ```

- [x] **Step 2: Generator.** Copy `golden-verilog.ts` → `golden-perl.ts`; language
  `"perl"`, fixture `"golden-perl.pl"`, registry `LANGUAGE_REGISTRY.perl`, output
  `golden/perl.json`. Run: `cd packages/core && npx tsx src/facts/__tests__/fixtures/langs/golden-perl.ts`
  → verify it reports **7 facts** (if the count differs, inspect the facts and the
  fixture before writing the golden — the golden pins what the extractor
  verifiably produces, and the count must match the design's expectation or the
  discrepancy gets explained in the commit message).

- [x] **Step 3: Test.** `golden-master.test.ts`: add `"perl"` to `GOLDEN_LANGUAGES`;
  update describe title to `"golden-master tests (Phase 5 + verilog + perl)"`.
  Run `pnpm test` → green.

- [x] **Step 4: Commit.** `git add -A && git commit -m "test: perl golden master"`

---

### Task 3: Build, smoke, docs

**Files:**
- Modify: `README.md`

- [x] **Step 1: Build + smoke.** `cd packages/core && pnpm build` (tsc emits TLA into
  dist; copy-queries picks up perl.scm automatically). Smoke: create
  `/tmp/perl-smoke/{lib.pl,Mod.pm}` (a sub + a package + a use each) and run a
  scan via the built dist, e.g.
  `node -e "import('./dist/index.js').then(async m => console.log(m.scanRepo({ repoRoot: '/tmp/perl-smoke' })))"`
  (adjust entry if scanRepo is exported elsewhere) → expect `byLanguage.perl` ≥ 1 file,
  facts for the sub/package/use. Also run one incremental scan to exercise the cache path.

- [x] **Step 2: Docs.** README line 24: `12 languages (...)` → `13 languages
  (..., Verilog/SystemVerilog, Perl)`; add changelog bullet near the verilog line:
  `- **Perl support (2026-12-11):** 13th language — tree-sitter-perl via ESM grammar preload (top-level await), golden-master tested, smoke-verified.`

- [x] **Step 3: Full verification.** Root `pnpm -r test` (core + mcp suites), `pnpm typecheck` if scripted. All green.

- [x] **Step 4: Commit.** `git add -A && git commit -m "docs: README 13 languages (perl); smoke-verified"`

---

## Final review

Dispatch a reviewer sub-agent over the full diff (`git diff 32512cb..HEAD`); address
findings; then `task-done`-style ledger note in the commit history if the run harness applies.
