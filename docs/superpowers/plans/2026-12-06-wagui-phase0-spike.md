# wagui Phase 0 — Spike Implementation Plan

> **Status: COMPLETE** — executed without per-step checkbox tracking; boxes below were never checked during execution. Evidence: spike artifacts under `spike/` and the recorded outcome in `ARCHIVE-SUMMARY.md` (extraction → EARS candidates → citation verification, exit criteria met).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Validate the wagui core hypothesis with minimal deterministic code: tree-sitter facts extraction → EARS spec candidates (produced by the host model) → mechanical citation verification with pass rate ≥ 90%. Measure per-module extraction time and approximate token cost to calibrate the Phase 1 budget model.

**Architecture:** A TypeScript monorepo with one package, `packages/core` (pure deterministic code: Zod models, digest, facts extraction, citation verifier), plus a `spike/` experiment directory (target repos, prompts, run artifacts, report). The MCP server and skills are out of scope for this phase — the spike drives the host model with scripts and prompt files.

**Tech Stack:** TypeScript 5.x, Node ≥ 20 (local env: Node 22), pnpm workspaces, Vitest, zod, tree-sitter + tree-sitter grammars (node bindings).

**Spec:** `docs/superpowers/specs/2026-12-06-wagui-design.md` (Phase 0 section + §6 data model + §12 risk table row 1)

## Global Constraints

- TypeScript 5.x + Node.js ≥ 20; pnpm workspaces (owner confirmed approach A, spec §3/D1).
- Core contains NO LLM client and manages NO API keys (D8: host-model only).
- Test framework: Vitest (D7).
- Core must be deterministic and run fully offline (spec §3).
- All generated docs and code comments in American English (owner requirement, 2026-12-06).
- v1 supported languages: C/C++, TypeScript/JavaScript, Python, Go, Java (owner requirement). Task 9 prepares the grammars and registry; the deep citation spike stays C-first.
- wagui ships as a **pi package** (owner requirement, spec §3). Task 11 prepares the package skeleton. Reference: https://docs.pi.dev/latest/packages — package dir with `extensions/`, `skills/`, `prompts/`, `themes/`; runtime deps in `dependencies`; keyword `pi-package`.
- The package must install cleanly on a fresh machine, including non-Node toolchain setup (npm deps + Python venv). Task 10 provides the setup scripts.
- Digest definition (locked): `sha256:<hex>`. For lines `[startLine, endLine]` (1-based, inclusive) of a file: normalize CRLF → LF, apply `trimEnd()` per line, join with `\n`, hash. Out-of-range line numbers throw `RangeError`.
- Target repos: GNU sed source tarball core subset (primary) + cJSON whole repo (smoke) (D9). Downloaded into `spike/targets/` and gitignored.
- Borrowed external code (if any) must keep MIT-family copyright notices. This spike borrows design only.

## Review Focus

These failure modes come from spec requirements that no single task tests directly. Each is wired into a specific task test:

1. **Macro and conditional-compilation code breaks citations** (spec §12 row 1): function-boundary extraction drifts in `#ifdef`/macro-heavy code → Task 4's macro-heavy fixture test locks in "extraction falls back to block granularity and the digest still matches".
2. **Digest sensitivity to CRLF / trailing whitespace**: legacy code from Windows would fail every digest → Task 3's CRLF fixture test locks in the normalization behavior.
3. **Citation path resolution base**: candidate `path` values resolve relative to repo root; absolute or escaping paths must never pass silently → Task 5's out-of-range/missing-file tests.
4. **Items with no valid sources must become `unverified`, never dropped** (spec §2 anti-goal "silent discard"): Task 5's verifier marks candidates with 0 resolvable sources as `unverified` and lists them separately in the report.
5. **Extraction performance**: extracting from files like `sed.c` (thousands of lines) must not stall → Task 6 logs per-file timing; the report includes this data.

---

### Task 1: Monorepo Scaffold

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `tsconfig.base.json`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/vitest.config.ts`
- Create: `packages/core/src/smoke.ts`, `packages/core/src/__tests__/smoke.test.ts`
- Create: `spike/README.md`

**Interfaces:**
- Consumes: nothing (first task)
- Produces: working `pnpm -r test` / `pnpm -r build` (tsc) workflow; package name `@wagui/core`

- [ ] **Step 1: Initialize the workspace and the core package**

`pnpm-workspace.yaml`: `packages: ["packages/*"]`. Root `package.json`: `private: true`, a `packageManager` field, scripts `"test": "pnpm -r test"` and `"build": "pnpm -r build"`, devDependencies `typescript@^5`, `vitest@^2`, `@types/node@^22`. `packages/core/package.json`: `name: "@wagui/core"`, `type: "module"`, scripts `test: "vitest run"`, `build: "tsc --noEmit"`, dependencies: `zod@^3`, `tree-sitter@^0.25`, `tree-sitter-c@^0.24`, `tree-sitter-cpp@^0.23`, `tree-sitter-javascript@^0.25`, `tree-sitter-typescript@^0.23`, `tree-sitter-python@^0.25`, `tree-sitter-go@^0.25`, `tree-sitter-java@^0.23`. `.gitignore` must at least contain: `node_modules/`, `dist/`, `spike/targets/`, `.venv/`, `spike/runs/**/facts.json` and `spike/runs/**/candidates.json` (keep run logs, ignore large artifacts; add `!spike/runs/**/README*` exceptions).

- [ ] **Step 2: Write the failing test**

`packages/core/src/__tests__/smoke.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { add } from "../smoke.js";
describe("smoke", () => { it("adds", () => expect(add(1, 2)).toBe(3)); });
```

- [ ] **Step 3: Run the test and confirm it fails** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL (`../smoke.js` does not exist).

- [ ] **Step 4: Implement `packages/core/src/smoke.ts`**

```ts
export function add(a: number, b: number): number { return a + b; }
```

`tsconfig.base.json`: `strict: true`, `target: "ES2022"`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`. Core's tsconfig `extends` it with `include: ["src"]`. `spike/README.md`: one or two sentences saying this directory is the Phase 0 experiment area and `targets/` is not committed.

- [ ] **Step 5: Run tests to confirm pass + build** — Run: `pnpm --filter @wagui/core test && pnpm --filter @wagui/core build`. Expected: 1 test PASS, tsc clean.

- [ ] **Step 6: Initial commit** (include the untracked `docs/` directory)

```bash
git add -A && git commit -m "chore: scaffold pnpm monorepo with @wagui/core and spike dir"
```

---

### Task 2: Zod Data Models (FactNode / Citation / SpecCandidate)

**Files:**
- Create: `packages/core/src/models/facts.ts`, `packages/core/src/models/citation.ts`, `packages/core/src/models/candidate.ts`, `packages/core/src/models/index.ts`
- Test: `packages/core/src/models/__tests__/models.test.ts`

**Interfaces:**
- Consumes: Task 1 scaffold
- Produces (all later tasks depend on these exact names):
  - `FactNodeSchema` / `type FactNode`: `{ id: string; kind: "function" | "macro" | "include" | "block"; name: string; file: string; startLine: number; endLine: number; digest: string }` (`file` is a POSIX path relative to repo root; `startLine`/`endLine` are 1-based inclusive)
  - `CitationSchema` / `type Citation`: `{ path: string; startLine: number; endLine: number; digest: string }`
  - `SpecCandidateSchema` / `type SpecCandidate`: `{ id: string; type: "requirement"; ears: string; statement: string; sources: Citation[] }`
  - `parseFacts(json: unknown): FactNode[]`, `parseCandidates(json: unknown): SpecCandidate[]` (zod array parse; error messages include the array index)

- [ ] **Step 1: Write the failing test** `models.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { parseFacts, parseCandidates } from "../index.js";
const fact = { id: "f1", kind: "function", name: "main", file: "sed.c",
  startLine: 10, endLine: 20, digest: "sha256:abc" };
const cand = { id: "c1", type: "requirement", ears: "When X, the system shall Y",
  statement: "…", sources: [{ path: "sed.c", startLine: 10, endLine: 20, digest: "sha256:abc" }] };
describe("models", () => {
  it("parses valid facts", () => { expect(parseFacts([fact])).toHaveLength(1); });
  it("rejects facts with bad kind", () => { expect(() => parseFacts([{ ...fact, kind: "route" }])).toThrow(); });
  it("parses valid candidates", () => { expect(parseCandidates([cand])).toHaveLength(1); });
  it("allows zero sources (unknown discipline)", () => {
    expect(parseCandidates([{ ...cand, id: "c2", sources: [] }])[0].sources).toEqual([]);
  });
  it("rejects line range start > end", () => {
    expect(() => parseFacts([{ ...fact, startLine: 20, endLine: 10 }])).toThrow();
  });
});
```

- [ ] **Step 2: Run tests and confirm they fail** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement the three model files + index**

Reject `startLine > endLine` with zod `.refine((v) => v.startLine <= v.endLine)` on both the FactNode and Citation schemas. `index.ts` re-exports everything and implements the two parse functions.

- [ ] **Step 4: Run tests to confirm pass** — Run: `pnpm --filter @wagui/core test`. Expected: 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src && git commit -m "feat(core): zod models for FactNode, Citation, SpecCandidate"
```

---

### Task 3: Digest Utility (Normalization + sha256)

**Files:**
- Create: `packages/core/src/verify/digest.ts`
- Test: `packages/core/src/verify/__tests__/digest.test.ts`
- Fixture: `packages/core/src/verify/__tests__/fixtures/digest-sample.c` (3 lines of C code, LF), `digest-sample-crlf.c` (same content, CRLF)

- [ ] **Step 1: Write the failing test** `digest.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeDigest } from "../digest.js";
const dir = mkdtempSync(join(tmpdir(), "wg-dig-"));
writeFileSync(join(dir, "a.c"), "int main(void)\n{ return 0; }\t\n");   // trailing tab must be trimEnd'ed
writeFileSync(join(dir, "crlf.c"), "int main(void)\r\n{ return 0; }\r\n");
describe("computeDigest", () => {
  it("is stable across CRLF vs LF for same content", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toBe(computeDigest(join(dir, "crlf.c"), 1, 2));
  });
  it("is deterministic", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toBe(computeDigest(join(dir, "a.c"), 1, 2));
  });
  it("starts with sha256: and is 71 chars", () => {
    expect(computeDigest(join(dir, "a.c"), 1, 2)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
  it("throws on out-of-range lines", () => {
    expect(() => computeDigest(join(dir, "a.c"), 1, 99)).toThrow();
  });
});
```

- [ ] **Step 2: Run tests and confirm they fail** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL.

- [ ] **Step 3: Implement `computeDigest(absPath: string, startLine: number, endLine: number): string`**

Read the file as UTF-8, replace `\r\n` with `\n`, split into lines, validate `1 <= startLine <= endLine <= lineCount` (throw `RangeError` otherwise), take lines `[startLine-1, endLine)`, apply `trimEnd()` to each, `join("\n")`, and return `sha256:<hex>` using `node:crypto`.

- [ ] **Step 4: Run tests to confirm pass** — Run: `pnpm --filter @wagui/core test`. Expected: digest tests PASS (9 total).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src && git commit -m "feat(core): normalized line-range digest with CRLF handling"
```

---

### Task 4: tree-sitter-c Facts Extraction

**Files:**
- Create: `packages/core/src/facts/extract-c.ts`
- Test: `packages/core/src/facts/__tests__/extract-c.test.ts`
- Fixture: `packages/core/src/facts/__tests__/fixtures/simple.c`, `macro-heavy.c`

**Interfaces:**
- Consumes: Task 2 `FactNodeSchema`, Task 3 `computeDigest`
- Produces: `extractCFacts(absPath: string, repoRoot: string): FactNode[]` — emits `function` / `macro` / `include` nodes for one C file; `id` format `${kind}:${name}:${startLine}`; `file` is relative to `repoRoot`

- [ ] **Step 1: Write the fixtures**

`simple.c`: one `#include`, one `#define MAX 10`, two functions (one multi-line, one containing a comment).
`macro-heavy.c`: legacy style — function definitions wrapped in `#ifdef`, function-like macro `#define SWAP(a,b) …`, macros spanning lines. The goal is not perfect parsing; it is that **every extracted node's digest recomputes and matches** (the acceptance criterion for the spec risk row).

- [ ] **Step 2: Write the failing test** `extract-c.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { extractCFacts } from "../extract-c.js";
import { computeDigest } from "../../verify/digest.js";
const fixtures = join(import.meta.dirname, "fixtures");
describe("extractCFacts simple.c", () => {
  const facts = extractCFacts(join(fixtures, "simple.c"), fixtures);
  it("finds both functions", () => {
    expect(facts.filter(f => f.kind === "function").map(f => f.name).sort())
      .toEqual(["helper", "main"]);
  });
  it("finds the include and the macro", () => {
    expect(facts.some(f => f.kind === "include")).toBe(true);
    expect(facts.some(f => f.kind === "macro" && f.name === "MAX")).toBe(true);
  });
  it("every fact digest recomputes from source", () => {
    for (const f of facts) {
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });
});
describe("extractCFacts macro-heavy.c", () => {
  const facts = extractCFacts(join(fixtures, "macro-heavy.c"), fixtures);
  it("extracts at least the top-level functions found by the parser", () => {
    expect(facts.filter(f => f.kind === "function").length).toBeGreaterThanOrEqual(1);
  });
  it("digests still verify (block granularity fallback)", () => {
    for (const f of facts) {
      expect(computeDigest(join(fixtures, f.file), f.startLine, f.endLine)).toBe(f.digest);
    }
  });
});
```

- [ ] **Step 3: Run tests and confirm they fail** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL (module does not exist).

- [ ] **Step 4: Implement `extract-c.ts`**

Locked decisions (implementation details are free):
- Load the grammar with `tree-sitter` + `tree-sitter-c` node bindings. If the native build fails, **do not fight it** — record the problem in the commit message and switch to the `web-tree-sitter` WASM route (`tree-sitter-wasms` package); tests stay the same.
- Walk the CST: `function_definition` → `kind: "function"` (name from the `function_declarator` identifier; anonymous pointer functions fall back to `"anonymous@<line>"`); `preproc_def`/`preproc_call` → `macro` or `include` (`#include` → `include`); skip parse-error nodes instead of throwing.
- **Macro-heavy extraction is a known risk**: when functions cannot be extracted reliably, degrade — emit the whole `#if*` block as a `kind: "block"` node (name = first 40 chars of the directive text). Digest verifiability beats semantic completeness.
- Line ranges come from the CST node: `startPosition.row + 1` / `endPosition.row + 1` (inclusive). Digests use Task 3's `computeDigest`.

- [ ] **Step 5: Run tests to confirm pass** — Run: `pnpm --filter @wagui/core test`. Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src && git commit -m "feat(core): tree-sitter-c fact extraction with block fallback for macro-heavy code"
```

---

### Task 5: Citation Verifier (citation verification + three-state counts)

**Files:**
- Create: `packages/core/src/verify/citations.ts`
- Test: `packages/core/src/verify/__tests__/citations.test.ts`
- Fixture: `packages/core/src/verify/__tests__/fixtures/repo/` (contains `real.c`; tests build valid candidates on the fly with precomputed digests)

**Interfaces:**
- Consumes: Task 2 `SpecCandidateSchema`, Task 3 `computeDigest`
- Produces:
  - `type CitationCheck = { citation: Citation; ok: boolean; reason?: "missing_file" | "line_range" | "digest_mismatch" }`
  - `type CandidateVerdict = { candidateId: string; status: "verified" | "unverified"; checks: CitationCheck[] }` (`unverified` = 0 resolvable sources; such verdicts are **kept in the result**, per the anti-goal "silent discard")
  - `verifyCandidates(candidates: SpecCandidate[], repoRoot: string): CandidateVerdict[]`
  - `passRate(verdicts: CandidateVerdict[]): { passed: number; total: number; rate: number }` (passed = candidates with ≥1 ok source; `unverified` counts in total but never in passed)

- [ ] **Step 1: Write the failing test** — cover: ① valid citation → verified; ② missing file → `missing_file`; ③ out-of-range lines → `line_range`; ④ digest mismatch (edit one source line) → `digest_mismatch`; ⑤ `sources: []` → status `unverified` and present in results; ⑥ `passRate` math (3 candidates, 1 unverified, 1 failing → passed 1 / total 3).

- [ ] **Step 2: Run tests and confirm they fail** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL.

- [ ] **Step 3: Implement `citations.ts`**

Resolve every `path` with `join(repoRoot, citation.path)`. Reject absolute paths: if `path.isAbsolute(p)`, record `reason: "missing_file"` instead of throwing. Catch `computeDigest`'s `RangeError` → `reason: "line_range"`.

- [ ] **Step 4: Run tests to confirm pass** — Run: `pnpm --filter @wagui/core test`. Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src && git commit -m "feat(core): citation verifier with unknown-discipline verdicts"
```

---

### Task 6: Fetch Target Repos + Run Facts Extraction (spike data 1/2)

**Files:**
- Create: `spike/scripts/extract.ts`, `spike/scripts/fetch-targets.sh`
- Modify: `packages/core/package.json` (add `tsx` devDep)
- Output (large files gitignored): `spike/runs/<YYYY-MM-DD>/sed/facts.json`, `spike/runs/<YYYY-MM-DD>/cjson/facts.json`, `spike/runs/<YYYY-MM-DD>/extract-log.md`

- [ ] **Step 1: Write `fetch-targets.sh`**

Download the official GNU sed tarball (`https://ftp.gnu.org/gnu/sed/sed-latest.tar.xz`) and extract into `spike/targets/sed/`; `git clone --depth 1 https://github.com/DaveGamble/cJSON.git spike/targets/cjson`. Locked core-subset definition: `sed.c`, `edit.c`, `compile.c` (GNU sed main logic); cJSON: all `.c` files.

- [ ] **Step 2: Write `extract.ts`**

CLI: `tsx spike/scripts/extract.ts <sourceDir> <repoRoot> --out <facts.json>`; call `extractCFacts` for each `.c` file, validate the aggregate with `parseFacts`, write JSON; print per-file timing (ms) and node counts to stderr.

- [ ] **Step 3: Run the extraction and log it**

Run: `bash spike/scripts/fetch-targets.sh && pnpm --filter @wagui/core exec tsx spike/scripts/extract.ts spike/targets/sed <repoRoot> --out spike/runs/$(date +%F)/sed/facts.json` (same for cJSON). Write per-file timing, node counts, and the list of parse-failed files into `extract-log.md`. Expected: the three sed files all produce function nodes without crashing; record timing for files > 5000 lines (Review Focus #5).

- [ ] **Step 4: Manual spot check** — open `sed/facts.json`, pick 5 function nodes, verify their line ranges with `sed -n 'X,Yp'`, and recompute one digest with a one-line node script. Record the result in `extract-log.md`.

- [ ] **Step 5: Commit**

```bash
git add spike/scripts spike/runs packages/core/package.json pnpm-lock.yaml
git commit -m "feat(spike): fact extraction runs on GNU sed core subset and cJSON"
```

---

### Task 7: EARS Candidate Generation (host-model driven) + Citation Verification Run (spike data 2/2)

**Files:**
- Create: `spike/prompts/ears-candidates.md`, `spike/scripts/verify.ts`, `spike/runs/<date>/sed/candidates.json`, `spike/runs/<date>/cjson/candidates.json`
- Output: `spike/runs/<date>/verify-log.md`

**Interfaces:**
- Consumes: Task 6 `facts.json`; Task 5 `verifyCandidates`/`passRate` (exposed via the `spike/scripts/verify.ts` CLI)
- Produces: the verification pass rate and the failure list (input to the Task 8 report)

- [ ] **Step 1: Write `spike/scripts/verify.ts`** — CLI: `tsx spike/scripts/verify.ts <candidates.json> <repoRoot>`; prints a JSON summary (passRate + a list of failed candidateIds with reasons); exits nonzero when rate < 0.9 (the mechanical go/no-go criterion). Add a `--backfill-digest` mode: for each source, look up the matching FactNode by path+line overlap and fill in its digest (the model must never invent digests).

- [ ] **Step 2: Write `spike/prompts/ears-candidates.md`**

Prompt template for the host model. Input = one module's facts subset + the matching source slices. Output = `SpecCandidate[]` JSON (Task 2 schema). Rules stated in the prompt: every statement uses EARS syntax; every source gives `path` + line range; **leave `digest` as an empty string — the tool backfills it**; candidates without evidence must have `sources: []` (unknown discipline).

- [ ] **Step 3: Run one round on a sed module**

In this pi session, follow the prompt to generate ≥ 20 candidates for one function-dense sed module (the script-execution part of `edit.c`); save `candidates.json`; run `verify.ts --backfill-digest`. Record wall-clock time and prompt/output character counts (approximate tokens = chars/4; note it is an approximation).

- [ ] **Step 4: Run one smoke round on the whole cJSON repo** — same process for cJSON (~3 `.c` files); generate and verify candidates; record timing.

- [ ] **Step 5: Failure-mode analysis** — classify every fail/unverified: path resolution / line range / digest mismatch (macros, conditional compilation) / hallucinated evidence. Write `verify-log.md`. This is the evidence material for the spec's exit criterion.

- [ ] **Step 6: Commit**

```bash
git add spike/scripts spike/prompts spike/runs
git commit -m "feat(spike): EARS candidate generation and citation verification runs"
```

---

### Task 8: Spike Report and Go/No-Go Decision

**Files:**
- Create: `spike/REPORT.md`

**Interfaces:**
- Consumes: Task 6 `extract-log.md`, Task 7 `verify-log.md`, and the two `candidates.json` files
- Produces: the go/no-go decision material for Phase 1

- [ ] **Step 1: Write the report.** It must contain:

1. **Citation verification pass rate** (sed module and cJSON separately, plus combined) against the ≥ 90% exit criterion
2. **Failure-mode list** with a mitigation per failure (only failures that survive digest backfill count as real)
3. **Measurements**: wall-clock time and approximate tokens for one-module candidate generation; per-file facts-extraction timing distribution
4. **Model-correction recommendation**: if < 90%, is the cause the prompt, the extraction granularity, or the digest definition (cite the spec §12 risk table for mitigations)
5. **An explicit go / no-go / go-with-changes conclusion**

- [ ] **Step 2: Commit**

```bash
git add spike/REPORT.md && git commit -m "docs(spike): phase 0 report with citation pass rate and go/no-go"
```

- [ ] **Step 3: Present the conclusion to the owner** — attach the report path; wait for the owner's go/no-go before writing the Phase 1 plan.

---

### Task 9: Multi-Language Grammar Preparation (v1 languages)

**Files:**
- Create: `packages/core/src/facts/languages.ts` (language registry)
- Create: `packages/core/src/facts/__tests__/languages.test.ts`
- Fixture: `packages/core/src/facts/__tests__/fixtures/langs/` with `sample.c`, `sample.cpp`, `sample.js`, `sample.ts`, `sample.py`, `sample.go`, `sample.java`

**Interfaces:**
- Consumes: Task 2 `FactNodeSchema`, Task 3 `computeDigest`, Task 4's grammar-loading pattern
- Produces: `LANGUAGE_REGISTRY: Record<LanguageId, LanguageSpec>` where `LanguageId = "c" | "cpp" | "javascript" | "typescript" | "python" | "go" | "java"` and `LanguageSpec = { id: LanguageId; extensions: string[]; grammarPackage: string; query: string }` (the `.scm` query text lives in `packages/core/src/facts/queries/<lang>.scm`); helper `languagesForFile(fileName: string): LanguageSpec | undefined`

Background (owner requirement, m00019): v1 supports C/C++, TS/JS, Python, Go, Java. Deep extraction quality for all languages is a Phase 1+ concern (spec Phase 5); this task only guarantees the toolchain is ready: grammars install, load, and parse a sample file per language, and every emitted node's digest recomputes.

- [ ] **Step 1: Write the language fixtures** — one small, idiomatic sample per language (a function + one language-typical construct each, e.g. C++ class method, JS arrow function, Python `def`, Go `func`, Java method).

- [ ] **Step 2: Write the failing test** `languages.test.ts` — for each of the 7 languages: grammar loads, parsing the sample produces ≥ 1 node with a valid line range, and the digest recomputes via `computeDigest`. Also test `languagesForFile("main.py")?.id === "python"` and that `.rs` (out of v1 scope) returns `undefined`.

- [ ] **Step 3: Run tests and confirm they fail** — Run: `pnpm --filter @wagui/core test`. Expected: FAIL (registry does not exist).

- [ ] **Step 4: Implement the registry + per-language generic extraction** — one generic `extractFacts(absPath: string, repoRoot: string, lang: LanguageSpec): FactNode[]` driven by a tree-sitter query per language (`queries/<lang>.scm`: C → function_definition/preproc; C++ → function_definition/class_specifier; JS/TS → function_declaration/arrow_function/class_method_definition; Python → function_definition/class_definition; Go → function_declaration/method_declaration; Java → method_declaration/class_declaration). Reuse the Task 4 fallback discipline: degrade to block granularity rather than emit unverifiable nodes. If a native grammar fails to build, fall back to `tree-sitter-wasms` and note it in the commit message.

- [ ] **Step 5: Run tests to confirm pass** — Run: `pnpm --filter @wagui/core test`. Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src && git commit -m "feat(core): multi-language registry and grammar smoke extraction (v1 languages)"
```

---

### Task 10: Toolchain Setup Scripts (npm + Python venv)

**Files:**
- Create: `scripts/setup.sh` (fresh-machine setup), `scripts/verify-env.sh` (post-setup check)
- Create: `scripts/python/requirements.txt` (Python deps for future tool adapters; start with a commented placeholder)
- Modify: root `package.json` (add scripts `"setup": "bash scripts/setup.sh"`, `"verify:env": "bash scripts/verify-env.sh"`)

Owner requirement (m00019): installing wagui must set up both npm dependencies and a Python venv with the needed Python packages. wagui's tool adapters (spec §5, external tool layer) and some SE tools may need Python; venv is created at `.venv/` in the repo root (gitignored in Task 1).

- [ ] **Step 1: Write `scripts/setup.sh`** — requirements (bash `set -euo pipefail`, idempotent, safe to re-run):
  1. Check `node >= 20` and `pnpm` (or npm) exist; fail with a clear message otherwise.
  2. `pnpm install` (installs native tree-sitter grammar builds).
  3. Create `.venv` with `python3 -m venv .venv` (skip if present); `.venv/bin/pip install -U pip` then `pip install -r scripts/python/requirements.txt`.
  4. Print next step: `scripts/verify-env.sh`.

- [ ] **Step 2: Write `scripts/verify-env.sh`** — checks: `node -v` ≥ 20; `pnpm --filter @wagui/core test` loads grammars (or a small node script requiring each grammar package resolves without error); `.venv/bin/python -c "import sys"` succeeds. Exit nonzero with a specific failure message per check.

- [ ] **Step 3: Run both scripts from a clean state** — `rm -rf node_modules packages/*/node_modules .venv && bash scripts/setup.sh && bash scripts/verify-env.sh`. Expected: both succeed. Record actual versions (node, python) in `scripts/README.md` (create it: purpose of each script, how to re-run, that `requirements.txt` is the Python manifest).

- [ ] **Step 4: Commit**

```bash
git add scripts package.json && git commit -m "feat: fresh-machine setup script (npm deps + python venv) and env verifier"
```

---

### Task 11: Pi Package Skeleton

**Files:**
- Create: `package.json` updates (root becomes the pi package manifest), `extensions/.gitkeep`-style placeholder or `extensions/wagui/index.ts` stub, `skills/wg-spike/SKILL.md` stub, `README.md`
- Reference: https://docs.pi.dev/latest/packages

Owner requirement (m00019): the project ships as a pi agent package. Pi discovers package content by convention (`extensions/`, `skills/`, `prompts/`, `themes/` directories) or via an explicit `"pi"` manifest in `package.json`; the `pi-package` keyword makes it eligible for gallery listing. Users install with `pi install npm:<pkg>` / `pi install git:<repo>` / `pi install <local-path>`. Pi installs the package's `dependencies` automatically, so native/tree-sitter deps belong in `dependencies`, not `devDependencies`. Host-provided packages (`@earendil-works/pi-*`) go in `peerDependencies` with `"*"`.

Phase 0 scope: skeleton + install verification only. The real `wg_*` tools (MCP server or pi extension tool registration) and the four skills are Phase 1+.

- [ ] **Step 1: Reshape the root package.json into a pi package** — add `"keywords": ["pi-package", "wagui", "spec"]`, `"pi": { "extensions": ["extensions/*/index.ts"], "skills": ["skills/*/SKILL.md"] }`, and a `"files"` whitelist (`extensions/`, `skills/`, `prompts/`, `packages/`, `scripts/`, `README.md`). Keep root scripts (`setup`, `verify:env`) working from an installed checkout.

- [ ] **Step 2: Add a minimal extension stub** — `extensions/wagui/index.ts` exporting the standard extension factory shape (loads at session start, registers nothing yet, logs "wagui extension loaded"). Verify pi loads it: `pi install <repo-path>` locally (or `pi -e ./extensions/wagui/index.ts`) and confirm no load errors.

- [ ] **Step 3: Add a skill stub** — `skills/wg-spike/SKILL.md` with frontmatter (name, description) explaining Phase 0 usage (drive `spike/prompts/ears-candidates.md` against the host model). Verify `pi list` shows it after local install.

- [ ] **Step 4: Write `README.md`** (American English, short): what wagui is (1 paragraph), install (`pi install …`, then `pnpm setup` note for dev checkout), how to run the Phase 0 spike, supported languages, link to spec.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: pi package skeleton (extensions + skills stubs, install verified locally)"
```

---

## Self-Review Notes

- **Spec coverage**: Phase 0's three requirements map to tasks — extraction → Tasks 4/6; EARS candidates + verification → Task 7; measurements → Task 6 Step 3 / Task 7 Steps 3–4 / Task 8. Exit criterion (≥ 90% or failure modes + mitigations) → Task 8. Macro risk → Task 4 + Review Focus #1.
- **Owner requirements (2026-12-06) coverage**: American English docs → all docs; v1 languages + tooling → Task 9; pi package distribution → Task 11; npm + Python venv setup scripts → Task 10; native tool bundling → Task 1 Step 1 dependency list + Task 11 README.
- **Naming consistency**: `computeDigest`, `extractCFacts`, `extractFacts`, `verifyCandidates`, `passRate`, `LANGUAGE_REGISTRY`, schema field names cross-checked across tasks.
- **Version pins**: tree-sitter 0.25.x series with per-language grammar packages matching the verified npm versions (tree-sitter-c 0.24.x, cpp 0.23.x, javascript 0.25.x, typescript 0.23.x, python 0.25.x, go 0.25.x, java 0.23.x). The plan pins `^` ranges; if a native build fails at install time, fall back to `tree-sitter-wasms` per Task 4 Step 4.