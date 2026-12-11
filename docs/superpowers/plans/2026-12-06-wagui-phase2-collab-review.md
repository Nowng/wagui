# Phase 2 — Collaborative review + coverage/drift gates Implementation Plan

> **Status: COMPLETE** — executed without per-step checkbox tracking; boxes below were never checked during execution. Evidence: review queue/decision workflow, coverage and drift gates shipped in `packages/core` (see `ARCHIVE-SUMMARY.md`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make spec review a first-class workflow (wg-spec skill + pre-screen reports + committed stores) and add the mechanical coverage and drift gates.

**Architecture:** New pure functions in `@wagui/core` (`computeCoverage`, `checkDrift`, `sampleForReview`) consumed by two new MCP tools (`wg_coverage`, `wg_check_drift`) and an extension of `wg_verify_citations`; a thin CI CLI for drift exit codes; a `wg-spec` skill playbook that drives the human review session through the existing store API. No new runtime dependencies.

**Tech Stack:** TypeScript (tsc build, ESM `.js` import specifiers), vitest, MCP SDK 1.x + zod raw-shape schemas, tree-sitter facts via existing `scanRepo`.

**Spec:** `docs/superpowers/specs/2026-12-06-wagui-phase2-design.md`

## Global Constraints

- Every spec write goes through the store API (`upsert`/`transition`/`note`/`link`) — never edit files under `specs/` directly. Iron rule.
- The agent never self-confirms: `confirmed` only via `transition`, which the state machine gates (all sources must verify).
- TDD: failing test first, then implementation, then commit. Test commands: `cd packages/core && pnpm exec vitest run` / `cd packages/mcp && pnpm exec vitest run`.
- **After any core change, run `cd packages/core && pnpm build` before running MCP tests or scripts** — `@wagui/mcp` and scripts import `@wagui/core` from `dist/`.
- Repo docs and code comments in American English; chat with the owner in Traditional Chinese.
- Commit style: `git -c user.name=sensei -c user.email=sensei@local commit -m "<type>(phase2): <subject>"`.
- No new runtime dependencies. `zod ^3`, `@modelcontextprotocol/sdk ^1.0.0`, `better-sqlite3`, `tree-sitter*` are the existing set.
- From Task 7 onward, `spike/runs/**/specs/` is tracked by git; `facts/` and `specs/_meta/index.db` stay ignored.
- `FactNode` fields: `{id, kind: "function"|"macro"|"include"|"block"|"annotation", name, file (POSIX, repo-relative), startLine, endLine (1-based inclusive), digest ("sha256:<hex>")}`.
- `Source` (spec citation) fields: `{path, startLine, endLine, digest, certainty?}`; empty-string digest = greenfield placeholder.

## Review Focus

1. Line shifts / reformatting above cited code must not produce false `changed` drift — the digest-moved lookup handles shifts; pinned by Task 2's insert-lines-above test.
2. Greenfield placeholder sources (empty digest) must be reported `unverifiable`, never `clean` — pinned by Task 2's empty-digest test.
3. Coverage gaps must never be silently dropped, and an empty denominator must not divide by zero — pinned by Task 1's empty-facts test.
4. Fidelity sampling must be deterministic for a given seed so a session can rerun the same sample — pinned by Task 6's determinism tests (core + MCP double-call).
5. A review session must leave a complete event log (every processed item ≥ 1 session event) or the audit must fail loudly — pinned by Task 10's audit step using `readEvents`.

---

### Task 1: Coverage core module (`computeCoverage`)

**Files:**
- Create: `packages/core/src/verify/coverage.ts`
- Test: `packages/core/src/verify/__tests__/coverage.test.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./verify/coverage.js";` after the sources export)

**Interfaces:**
- Consumes: `FactNode` from `../models/index.js`, `Source` from `../models/index.js`.
- Produces:
  ```ts
  export type CoverageGap = { path: string; kind: "function" | "macro"; name: string; startLine: number; endLine: number };
  export type CoverageModule = { covered: number; total: number };
  export type CoverageReport = {
    denominator: number;
    covered: number;
    gaps: CoverageGap[];
    byModule: Record<string, CoverageModule>; // key = basename of fact.file
  };
  export function computeCoverage(
    facts: FactNode[],
    nodes: Array<{ id: string; sources: Source[] }>,
    opts?: { module?: string; kind?: "function" | "macro" },
  ): CoverageReport;
  ```

- [ ] **Step 1: Write the failing test**

`coverage.test.ts` — handcrafted facts (no tree-sitter needed):

```ts
import { describe, it, expect } from "vitest";
import { computeCoverage } from "../coverage.js";
import type { FactNode, Source } from "../../models/index.js";

const fn = (name: string, file: string, s: number, e: number): FactNode => ({
  id: `fact:${name}`, kind: "function", name, file, startLine: s, endLine: e, digest: "sha256:x",
});
const cite = (path: string, s: number, e: number): Source =>
  ({ path, startLine: s, endLine: e, digest: "" });

const facts: FactNode[] = [
  fn("parse_value", "src/parse.c", 10, 20),
  fn("free_value", "src/parse.c", 22, 30),
  { id: "fact:M", kind: "macro", name: "M", file: "src/util.h", startLine: 1, endLine: 2, digest: "sha256:x" },
  { id: "fact:I", kind: "include", name: "<stdio.h>", file: "src/parse.c", startLine: 1, endLine: 1, digest: "sha256:x" },
];

describe("computeCoverage", () => {
  it("counts only function/macro facts in the denominator", () => {
    const r = computeCoverage(facts, []);
    expect(r.denominator).toBe(3);
    expect(r.covered).toBe(0);
    expect(r.gaps).toHaveLength(3);
    expect(r.gaps.map((g) => g.name).sort()).toEqual(["M", "free_value", "parse_value"]);
  });
  it("marks a fact covered when a node cites its exact range", () => {
    const nodes = [{ id: "a", sources: [cite("src/parse.c", 10, 20)] }];
    const r = computeCoverage(facts, nodes);
    expect(r.covered).toBe(1);
    expect(r.gaps.map((g) => g.name)).toEqual(["M", "free_value"]);
  });
  it("groups byModule by file basename", () => {
    const r = computeCoverage(facts, []);
    expect(r.byModule).toEqual({ "parse.c": { covered: 0, total: 2 }, "util.h": { covered: 0, total: 1 } });
  });
  it("filters by module and kind", () => {
    expect(computeCoverage(facts, [], { module: "parse.c" }).denominator).toBe(2);
    expect(computeCoverage(facts, [], { kind: "macro" }).denominator).toBe(1);
  });
  it("handles an empty denominator without NaN or throw", () => {
    const r = computeCoverage([], []);
    expect(r).toMatchObject({ denominator: 0, covered: 0, gaps: [], byModule: {} });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/verify/__tests__/coverage.test.ts`
Expected: FAIL — cannot resolve `../coverage.js`.

- [ ] **Step 3: Implement `coverage.ts`**

Approach: denominator = facts filtered by `kind ∈ {function, macro}` (then `opts.kind`/`opts.module` = basename of `fact.file`); cited-range key set from all node sources as `` `${path}:${startLine}-${endLine}` ``; a fact is covered when its key is in the set. `gaps` = uncovered denominator facts mapped to `CoverageGap` (no synthetic ids). `byModule` accumulated over the filtered denominator.

- [ ] **Step 4: Add the export and run the full core suite**

Add `export * from "./verify/coverage.js";` to `packages/core/src/index.ts`.
Run: `cd packages/core && pnpm exec vitest run`
Expected: all core tests PASS (76+ = 71 existing + 5 new).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/verify/coverage.ts packages/core/src/verify/__tests__/coverage.test.ts packages/core/src/index.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): coverage module — function/macro facts lacking spec citations"
```
### Task 2: Drift core module (`checkDrift`)

**Files:**
- Create: `packages/core/src/verify/drift.ts`
- Test: `packages/core/src/verify/__tests__/drift.test.ts` + fixture `packages/core/src/verify/__tests__/fixtures/drift/a.c`
- Modify: `packages/core/src/index.ts` (add `export * from "./verify/drift.js";`)

**Interfaces:**
- Consumes: `FactNode`, `Source` (models); `computeDigest` from `../verify/digest.js` (test-side only).
- Produces:
  ```ts
  export type DriftItem = {
    specId: string;
    path: string;
    kind: "changed" | "moved" | "missing";
    oldRange: [number, number];
    newRange?: [number, number];
    oldDigest?: string;
    newDigest?: string;
  };
  export type DriftReport = { clean: number; unverifiableIds: string[]; drift: DriftItem[] };
  export function checkDrift(
    nodes: Array<{ id: string; sources: Source[] }>,
    facts: FactNode[],
    repoRoot: string,
  ): DriftReport;
  ```

- [ ] **Step 1: Write the failing test**

`drift.test.ts` uses a fixture `fixtures/drift/a.c` (created in Step 1) whose content the test reads to build real digests via `computeDigest` — facts are handcrafted, so no tree-sitter needed:

```ts
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { checkDrift } from "../drift.js";
import { computeDigest } from "../digest.js";
import type { FactNode, Source } from "../../models/index.js";

const FIX = join(__dirname, "fixtures", "drift");
const fileAbs = join(FIX, "a.c");

const src = (s: number, e: number, digest: string): Source =>
  ({ path: "a.c", startLine: s, endLine: e, digest });
const fact = (name: string, s: number, e: number, digest: string): FactNode => ({
  id: `fact:${name}:${s}`, kind: "function", name, file: "a.c", startLine: s, endLine: e, digest,
});

describe("checkDrift", () => {
  it("clean when the cited range still holds the same digest", () => {
    const d = computeDigest(fileAbs, 1, 3);
    const r = checkDrift([{ id: "n1", sources: [src(1, 3, d)] }], [fact("f", 1, 3, d)], FIX);
    expect(r).toEqual({ clean: 1, unverifiableIds: [], drift: [] });
  });
  it("changed when content at the cited range differs", () => {
    const d = "sha256:stale";
    const r = checkDrift([{ id: "n1", sources: [src(1, 3, d)] }], [fact("f", 1, 3, computeDigest(fileAbs, 1, 3))], FIX);
    expect(r.drift).toHaveLength(1);
    expect(r.drift[0]).toMatchObject({ specId: "n1", kind: "changed", oldRange: [1, 3], newDigest: computeDigest(fileAbs, 1, 3) });
  });
  it("moved when the same digest exists at a different range in the file", () => {
    const d = computeDigest(fileAbs, 1, 3);
    const r = checkDrift(
      [{ id: "n1", sources: [src(1, 3, d)] }],
      [fact("f", 6, 8, d), fact("g", 1, 3, "sha256:other")],
      FIX,
    );
    expect(r.drift).toEqual([
      expect.objectContaining({ specId: "n1", kind: "moved", oldRange: [1, 3], newRange: [6, 8] }),
    ]);
  });
  it("missing when the file has no fact matching by range, digest, or overlap", () => {
    const r = checkDrift(
      [{ id: "n1", sources: [src(100, 110, "sha256:gone")] }],
      [fact("f", 1, 3, computeDigest(fileAbs, 1, 3))],
      FIX,
    );
    expect(r.drift).toEqual([expect.objectContaining({ specId: "n1", kind: "missing", oldRange: [100, 110] })]);
  });
  it("missing when the file is gone", () => {
    const r = checkDrift(
      [{ id: "n1", sources: [{ path: "nope.c", startLine: 1, endLine: 3, digest: "sha256:x" }] }],
      [],
      FIX,
    );
    expect(r.drift).toEqual([expect.objectContaining({ specId: "n1", kind: "missing", path: "nope.c" })]);
  });
  it("empty-digest sources are unverifiable, never clean", () => {
    const r = checkDrift([{ id: "n1", sources: [src(1, 3, "")] }], [], FIX);
    expect(r.clean).toBe(0);
    expect(r.unverifiableIds).toEqual(["n1"]);
    expect(r.drift).toEqual([]);
  });
});
```

Fixture `fixtures/drift/a.c` (10 lines; lines 1–3 and 6–8 must have distinct content):

```c
int original_head(void) {
  return 1;
}

int middle(void) { return 0; }

int moved_body(void) {
  return 2;
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/core && pnpm exec vitest run src/verify/__tests__/drift.test.ts`
Expected: FAIL — cannot resolve `../drift.js`.

- [ ] **Step 3: Implement `drift.ts`**

Per source, in order: (1) empty digest → collect node id into `unverifiableIds` (dedupe) and skip; (2) `join(repoRoot, source.path)` missing → `missing`; (3) fact with same `file`+`startLine`+`endLine`: equal digest → `clean`, else `changed` (with `newDigest`); (4) else fact in same file with `digest === source.digest` → `moved` (with `newRange`); (5) else fact in same file overlapping the cited range → `changed`; (6) else → `missing`. One `DriftItem` per drifted source; `clean` counts clean sources. Facts index built once per call keyed by `file`.

- [ ] **Step 4: Add the export and run the full core suite**

Add `export * from "./verify/drift.js";` to `packages/core/src/index.ts`.
Run: `cd packages/core && pnpm exec vitest run`
Expected: all core tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/verify/drift.ts packages/core/src/verify/__tests__/drift.test.ts packages/core/src/verify/__tests__/fixtures/drift/a.c packages/core/src/index.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): drift module — digest-based changed/moved/missing detection"
```

### Task 3: Drift CI CLI (`wg-check-drift`)

**Files:**
- Create: `packages/core/scripts/wg-check-drift.ts`
- Modify: `packages/core/package.json` (add `"wg-drift": "tsx scripts/wg-check-drift.ts"` to `scripts`)

**Interfaces:**
- Consumes: `SpecStore` (`store/list()`), `scanRepo` + `loadFacts` (`../src/facts/scan.js`), `checkDrift` (`../src/verify/drift.js`).
- Produces: CLI contract used by CI and Task 5's smoke check:
  `pnpm exec tsx packages/core/scripts/wg-check-drift.ts <storeRoot> <sourceRoot> <factsPath>`
  → prints one JSON object `{clean, unverifiableIds, drift, summary}` to stdout; exit 0 = no drift, 1 = drift found, 2 = error (message on stderr).

- [ ] **Step 1: Implement the CLI**

Approach: parse argv (exit 2 with usage on wrong count); `SpecStore.open(storeRoot, {sourceRoot})`; `scanRepo({repoRoot: sourceRoot, outPath: factsPath, incremental: true})`; `loadFacts(factsPath).facts`; `checkDrift(store.list().map((f) => f.node), facts, sourceRoot)`; print JSON with `summary: {clean, unverifiable: unverifiableIds.length, driftCount}`; `process.exitCode = drift.length ? 1 : 0`; wrap everything in try/catch → stderr + exit 2.

- [ ] **Step 2: Smoke-test against the sed store (integration)**

Run: `cd /mnt/md0/raid0_home/sensei/works/wagui && pnpm exec tsx packages/core/scripts/wg-check-drift.ts spike/runs/phase1/sed spike/targets/sed/sed spike/runs/phase1/sed/facts/facts.json; echo "exit=$?"`
Expected: JSON with `driftCount: 0` and `exit=0`. (If the sed store's `sourceRoot` differs, pass the actual source root recorded in `spike/runs/phase1/sed/verify-log.md`.)

- [ ] **Step 3: Negative smoke — drift fires on a mutated copy**

```bash
cp -r spike/targets/sed/sed /tmp/sed-drift-check && cd /mnt/md0/raid0_home/sensei/works/wagui
# mutate one cited function body inside the copy
sed -i 's/return 1;/return 111;/' /tmp/sed-drift-check/compile.c 2>/dev/null || true
pnpm exec tsx packages/core/scripts/wg-check-drift.ts spike/runs/phase1/sed /tmp/sed-drift-check /tmp/sed-drift-facts.json; echo "exit=$?"
rm -rf /tmp/sed-drift-check /tmp/sed-drift-facts.json
```
Expected: `exit=1` with at least one `DriftItem` (kind `changed` or `moved`). If the `sed -i` target line does not exist in compile.c, mutate any line inside a cited range instead (pick one from `spike/runs/phase1/sed/batches/`); the check is that drift fires, not which line.

- [ ] **Step 4: Commit**

```bash
git add packages/core/scripts/wg-check-drift.ts packages/core/package.json
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): wg-check-drift CLI with CI exit codes"
```

---

### Task 4: `wg_coverage` MCP tool

**Files:**
- Modify: `packages/mcp/src/server.ts` (add tool after the `wg_scan` block)
- Modify: `packages/mcp/src/__tests__/server.test.ts` (tool count + new tests)

**Interfaces:**
- Consumes: `computeCoverage`, `scanRepo`, `loadFacts` from `@wagui/core`; `resolveStore`, `openStore`, `text`, `fail` from `server.ts`.
- Produces: MCP tool `wg_coverage` with inputSchema `{ root: string (min 1); module?: string; kind?: "function" | "macro"; factsPath?: string }` (zod raw shape, matching file style). Handler: resolve store; `factsPath ??= join(store.root, "facts", "facts.json")`; if not `existsSync(factsPath)` run `scanRepo({ repoRoot: store.sourceRoot, outPath: factsPath, incremental: true })`; then `text(computeCoverage(loadFacts(factsPath).facts, store.list().map((f) => f.node), { module: args.module, kind: args.kind }))`.

- [ ] **Step 1: Update the failing tool-list test**

In `server.test.ts`, change the test currently named `lists exactly the 11 wg_ tools` (line ~63) to expect 12 tools and include `"wg_coverage"` in the sorted name list. Run: `cd packages/mcp && pnpm exec vitest run` → FAIL (12 ≠ 11).

- [ ] **Step 2: Add `wg_coverage` handler in `server.ts`**

Follow the existing `server.registerTool("wg_scan", { description, inputSchema }, async (args) => { try { ... } catch (error) { return fail(error); } })` pattern exactly. Add `import { join } from "node:path";` and `existsSync` from `node:fs` if not already imported; import `computeCoverage`, `scanRepo`, `loadFacts` from `@wagui/core`.

- [ ] **Step 3: Add e2e tests with a HANDCRAFTED facts file (no tree-sitter in mcp tests)**

New tests in `server.test.ts` (follow the existing fixture-repo setup style already used by `wg_store_open`/`wg_verify_citations` tests — create a temp dir with a tiny `.c` file):

1. `wg_coverage reports gaps and coverage from a provided facts file`: write `facts/facts.json` (shape `{ generatedAt, fileCount, facts: [ { id, kind: "function", name, file, startLine, endLine, digest } ] }`) with 2 functions; upsert one spec node citing one function via `wg_spec_upsert`; call `wg_coverage` with `{ root, factsPath }` → JSON has `denominator: 2, covered: 1` and one gap naming the uncited function.
2. `wg_coverage works with zero specs`: call with no upserts → `denominator: 2, covered: 0, gaps` length 2.
3. `wg_coverage on a missing store fails loudly`: `{ root: <nonexistent> }` → `isError: true`.

Run: `cd packages/mcp && pnpm exec vitest run` → all PASS.

- [ ] **Step 4: Build + commit**

```bash
cd packages/core && pnpm build   # only if core changed; not needed here — skip if unchanged
git add packages/mcp/src/server.ts packages/mcp/src/__tests__/server.test.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): wg_coverage MCP tool"
```

---

### Task 5: `wg_check_drift` MCP tool

**Files:**
- Modify: `packages/mcp/src/server.ts` (add tool after `wg_coverage`)
- Modify: `packages/mcp/src/__tests__/server.test.ts` (tool count 12 → 13 + tests)

**Interfaces:**
- Consumes: `checkDrift`, `scanRepo`, `loadFacts` from `@wagui/core`.
- Produces: MCP tool `wg_check_drift` with inputSchema `{ root: string (min 1); factsPath?: string }`. Handler: resolve store; same facts-resolution pattern as `wg_coverage`; then `text(checkDrift(store.list().map((f) => f.node), loadFacts(factsPath).facts, store.sourceRoot))`.

- [ ] **Step 1: Update the failing tool-list test**

Change `lists exactly the 12 wg_ tools` → 13 tools including `"wg_check_drift"`. Run mcp vitest → FAIL.

- [ ] **Step 2: Add handler in `server.ts`**

Same pattern as Task 4. Import `checkDrift`.

- [ ] **Step 3: Add e2e tests**

Use `computeDigest` from `@wagui/core` to build a realistic fixture (temp repo dir with `a.c` = e.g. `int add(int a, int b) { return a + b; }\n` plus a filler line above):

1. `wg_check_drift reports clean when digests match`: handcrafted facts.json with the exact function range + its real digest; spec node citing that range with the same digest → `{ clean: 1, unverifiableIds: [], drift: [] }`.
2. `wg_check_drift flags changed source`: same setup, then rewrite `a.c` inside the cited range; facts recomputed by the test (call `computeDigest` after mutation) → `drift` has one item with `kind: "changed"` and the spec id.
3. `wg_check_drift reports empty-digest sources as unverifiable`: node citing a range with `digest: ""` → `unverifiableIds` contains the id, `clean` 0.
4. `wg_check_drift on a missing store fails loudly` → `isError: true`.

Run mcp vitest → all PASS. Then commit:

```bash
git add packages/mcp/src/server.ts packages/mcp/src/__tests__/server.test.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): wg_check_drift MCP tool"
```

---

### Task 6: Fidelity sampling core + `wg_verify_citations` extension

**Files:**
- Create: `packages/core/src/verify/fidelity.ts`
- Test: `packages/core/src/verify/__tests__/fidelity.test.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./verify/fidelity.js";`)
- Modify: `packages/mcp/src/server.ts` (`wg_verify_citations` handler, currently at ~251-265)
- Modify: `packages/mcp/src/__tests__/server.test.ts`

**Interfaces:**
- Produces (core):
  ```ts
  export type FidelitySample = { ids: string[]; seed: string; requested: number };
  export function sampleForReview(
    nodes: Array<{ id: string; sources?: Array<{ path?: string }> }>,
    opts?: { sample?: number; seed?: string },
  ): FidelitySample;
  ```
  Algorithm: `requested = opts.sample ?? Math.max(20, Math.ceil(0.1 * nodes.length))`; if 0 or no nodes → `ids: []`. Group nodes by module = `dirname(sources[0]?.path ?? "")` (empty string group keyed `"."`). Sort group names. `seed = opts.seed ?? "<unset>"`. Seeded PRNG: xmur3 string hash → mulberry32; shuffle each group with it. Round-robin across sorted groups taking shuffled members until `requested` ids collected (never exceed group size). Deterministic for a given `(nodes order, opts.seed)`.
- Consumes (mcp): existing `verifyStoreSpecs`; new `sampleForReview`.

- [ ] **Step 1: Write failing core tests** (`fidelity.test.ts`)

```ts
import { describe, it, expect } from "vitest";
import { sampleForReview } from "../fidelity.js";

const node = (id: string, path: string) => ({ id, sources: [{ path }] });
const a = Array.from({ length: 30 }, (_, i) => node(`a${i}`, "src/parse.c"));
const b = Array.from({ length: 30 }, (_, i) => node(`b${i}`, "src/util.c"));
const all = [...a, ...b];

describe("sampleForReview", () => {
  it("defaults to 10% with a floor of 20", () => {
    expect(sampleForReview(all).requested).toBe(20);
    expect(sampleForReview(all).ids).toHaveLength(20);
    expect(sampleForReview(Array.from({ length: 500 }, (_, i) => node(`n${i}`, "x.c"))).requested).toBe(50);
  });
  it("is deterministic for a fixed seed", () => {
    const r1 = sampleForReview(all, { sample: 10, seed: "s1" });
    const r2 = sampleForReview(all, { sample: 10, seed: "s1" });
    expect(r1.ids).toEqual(r2.ids);
  });
  it("differs across seeds", () => {
    const r1 = sampleForReview(all, { sample: 10, seed: "s1" }).ids;
    const r2 = sampleForReview(all, { sample: 10, seed: "s2" }).ids;
    expect(r1).not.toEqual(r2);
  });
  it("stratifies evenly across modules", () => {
    const ids = sampleForReview(all, { sample: 10, seed: "s" }).ids;
    const inA = ids.filter((i) => i.startsWith("a")).length;
    expect(inA).toBe(5);
  });
  it("handles empty input and sample 0", () => {
    expect(sampleForReview([]).ids).toEqual([]);
    expect(sampleForReview(all, { sample: 0 }).ids).toEqual([]);
  });
  it("caps at population size", () => {
    expect(sampleForReview(all, { sample: 1000 }).ids).toHaveLength(all.length);
  });
});
```

- [ ] **Step 2: Run → FAIL** (`pnpm exec vitest run src/verify/__tests__/fidelity.test.ts`)

- [ ] **Step 3: Implement `fidelity.ts`** (xmur3 + mulberry32 inline; no deps), add export to `src/index.ts`.

- [ ] **Step 4: Full core suite + build**

Run: `cd packages/core && pnpm exec vitest run` → all PASS. Then `pnpm build` (mcp imports dist).

- [ ] **Step 5: Extend `wg_verify_citations` in `server.ts` (TDD)**

First update/add mcp tests:
1. Existing full-verify test still passes unchanged (backward compatible: no `sample`, no `ids` → full report).
2. `wg_verify_citations samples deterministically within a session`: open store, upsert ≥5 nodes, call with `{ root, sample: 3 }` → response JSON has `ids` (length 3, subset of store ids) and `verdicts` for exactly those ids; a second identical call returns the SAME ids (same-day seed `${root}:${UTC date}`).
3. `wg_verify_citations accepts explicit ids`: `{ root, ids: ["<one known id>"] }` → returns that node's verdicts only.
4. `wg_verify_citations with unknown id fails loudly`: `{ root, ids: ["ghost"] }` → `isError: true` (store.get returns null → throw `unknown spec: ghost`).

Then modify the handler: `inputSchema: { root, sample: z.number().int().positive().optional(), ids: z.array(z.string()).optional() }`; selection order: explicit `ids` → resolve each via `store.get` (null → throw `new Error(\`unknown spec: ${id}\`)`); else `sample` → `sampleForReview(allNodes, { sample: args.sample, seed: \`${args.root}:${new Date().toISOString().slice(0, 10)}\` })`; else full list. Response: FULL path (no sample/ids) returns the CURRENT `{ verdicts, passRate }` shape UNCHANGED (backward compat); sampled/ids paths return `{ ids, seed?, verdicts, passRate }`. Document in the tool description.

Run: `cd packages/mcp && pnpm exec vitest run` → all PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/verify/fidelity.ts packages/core/src/verify/__tests__/fidelity.test.ts packages/core/src/index.ts packages/mcp/src/server.ts packages/mcp/src/__tests__/server.test.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(phase2): deterministic fidelity sampling + wg_verify_citations sample/ids modes"
```

---

### Task 7: Track spec stores in git

**Files:**
- Modify: `.gitignore`

**Interfaces:** none (hygiene). Design §5: `specs/` (incl. `_meta/graph.json`, `_meta/events.jsonl`) becomes tracked truth; `index.db` and `facts/` stay ignored.

- [ ] **Step 1: Edit `.gitignore`**

Replace `spike/runs/phase1/*/specs/` with `spike/runs/**/specs/_meta/index.db`. Keep `spike/runs/**/facts.json` and the README negation lines.

- [ ] **Step 2: Verify ignore rules**

Run: `git check-ignore -v spike/runs/phase1/sed/specs/impl-notes/x.md` → no output (now tracked-able); `git check-ignore -v spike/runs/phase1/sed/specs/_meta/index.db` → matches the new rule; `git check-ignore -v spike/runs/phase1/sed/facts/facts.json` → still ignored.

- [ ] **Step 3: Commit the stores**

```bash
git add .gitignore "spike/runs/phase1/sed/specs" "spike/runs/phase1/cjson/specs"
git status --porcelain | grep -c "specs/" # expect ~336 files (203 sed + 133 cJSON)
git -c user.name=sensei -c user.email=sensei@local commit -m "chore(phase2): commit sed and cJSON spec stores as review baseline"
git ls-files | grep -c "specs/.*\.md$" # expect 336
git ls-files | grep -c "index.db" # expect 0
```

If counts mismatch, STOP and investigate before committing further.

---

### Task 8: `wg-spec` review skill

**Files:**
- Create: `skills/wg-spec/SKILL.md` (frontmatter: `name: wg-spec`, description per design §4: use when reviewing/mining/confirming spec items, processing the under_review queue, or reporting coverage/drift/fidelity)

**Interfaces:** documents the tool surface only (no code). Must reference the real tools: `wg_store_open`, `wg_coverage`, `wg_spec_query`, `wg_spec_search`, `wg_spec_get`, `wg_spec_upsert`, `wg_spec_transition`, `wg_spec_link`, `wg_spec_note`, `wg_verify_citations`, `wg_check_drift`, `wg_scan`, `wg_reverse_report`.

- [ ] **Step 1: Write SKILL.md** — playbook (design §4):
  1. **Queue**: `wg_coverage` + `wg_spec_query {status:"under_review"}` grouped by module; sort by confidence asc.
  2. **Pre-screen**: agent reads evidence, produces `spike/runs/review/<target>-prescreen-<date>.md` (committed): per item — id, title, evidence excerpt (`path:lines`), recommendation (`confirm` / `needs-edit` / `reject` / `delete`) + one-line rationale.
  3. **Review**: human per-item dialogue (show evidence + rationale, ask decision) or reads the markdown report directly; fidelity spot-checks via `wg_verify_citations {root, sample: 20}` — host model reads cited code vs spec, rates faithfulness, human adjudicates; record via `wg_spec_note` (action `"note"`).
  4. **Decisions** (store API only, iron rule): confirm → `wg_spec_transition {to:"confirmed"}` (state machine enforces all sources verified); needs-edit → `wg_spec_upsert` with revised node; reject → `wg_spec_transition {to:"unknown"}` + `wg_spec_note` explaining why (under_review→unknown is legal, no successor edge needed; keeps the unknown discipline); delete → `wg_spec_transition {to:"deleted"}` requires successor `supersedes` edge + note.
  5. **Close**: `wg_check_drift` before/after code changes; event-log audit — `readEvents(specs/_meta/events.jsonl)` shows ≥1 session event per processed item, else the session is incomplete and must not be reported as done.

- [ ] **Step 2: Verify skill/tool-name consistency**

Run: `grep -o "wg_[a-z_]*" skills/wg-spec/SKILL.md | sort -u` — every name must exist in the registered tool list (cross-check `packages/mcp/src/server.ts`).

- [ ] **Step 3: Commit**

```bash
git add skills/wg-spec/SKILL.md
git -c user.name=sensei -c user.email=sensei@local commit -m "docs(phase2): wg-spec skill — collaborative review playbook"
```

---

### Task 9: Sed pre-screen report (agent-generated, committed)

**Files:**
- Create: `spike/runs/review/sed-prescreen-2026-12-06.md`
- Temp script (delete after): `/tmp/prescreen.mts` — run with `cd packages/core && pnpm exec tsx /tmp/prescreen.mts` (absolute imports from `../` core src or dist; use dist build to match runtime)

**Interfaces:** Consumes `SpecStore.open("spike/runs/phase1/sed")` and the committed store from Task 7. Produces a markdown report the owner reviews in Task 10.

- [ ] **Step 1: Generate the grouping data**

Script: open store, `list()`, group nodes by `dirname(sources[0]?.path ?? ".")`, sort groups; per node emit: id, type, status, nature, confidence, title, evidence `path:startLine-endLine`, and — for each node — whether `verifySpecSources(node.sources, store.sourceRoot)` passes (it should: sed store verified 203/203 at Phase 1 close). Write raw JSON to `/tmp/sed-prescreen.json`.

- [ ] **Step 2: Verify counts**

Run: `jq length /tmp/sed-prescreen.json` → 203 items; every id matches `^[a-z][a-z0-9.-]*$`.

- [ ] **Step 3: Author the report (agent judgment, not script)**

For every item, read the cited evidence (file ranges) and assign a recommendation with a one-line rationale:
- `confirm` — spec text faithfully describes the cited code, low risk (bulk of impl-notes derived from clear function/macro bodies);
- `needs-edit` — wording drift, missing constraint, or stale range;
- `reject` — wrong/no relationship to code (keep as `unknown`);
- `delete` — superseded by another node (requires successor edge — flag, decide in session).

Report format (`spike/runs/review/sed-prescreen-2026-12-06.md`): header (store root, node count, verify status, date), then one section per module group, each item: `- [ ] <id> — <title>` + `evidence: path:lines` + `recommend: <action> — <rationale>`. Checkboxes let the owner tick during the session.

- [ ] **Step 4: Commit**

```bash
git add spike/runs/review/sed-prescreen-2026-12-06.md
git -c user.name=sensei -c user.email=sensei@local commit -m "docs(phase2): sed pre-screen report — 203 items with recommendations"
```

---

### Task 10: Review session on sed (manual, with owner) — exit evidence

**Files:**
- Modify: `spike/runs/phase1/sed/specs/**` (via store API only)
- Create: `spike/runs/review/sed-session-1.md`

**Interfaces:** Uses MCP tools through pi (or direct store calls via tsx if MCP is unavailable in the session) + `readEvents` from `@wagui/core`.

- [ ] **Step 1: Baseline**

`wg_check_drift` (or CLI `pnpm exec tsx packages/core/scripts/wg-check-drift.ts spike/runs/phase1/sed spike/targets/sed/sed spike/runs/phase1/sed/facts/facts.json`) → expect exit 0, `drift: []`. Record `counts()` → confirm under_review = 203.

- [ ] **Step 2: Process ≥ 50 items with the owner**

Walk the pre-screen report (Task 8 playbook): per item the owner decides confirm / needs-edit / reject / delete; apply ONLY via store API (`wg_spec_transition` / `wg_spec_upsert` / `wg_spec_note`). Every decision must produce ≥1 event in the event log. Log the session decisions live in `sed-session-1.md`.

- [ ] **Step 3: Fidelity spot-check**

`wg_verify_citations { root: <sed store>, sample: 20 }` → read the sampled nodes' cited code vs spec text; rate faithfulness (faithful / drifted / wrong) with rationale; record drift findings as `wg_spec_note` on the affected nodes; owner adjudicates.

- [ ] **Step 4: Event-log audit (gate)**

Script: `readEvents("spike/runs/phase1/sed/specs/_meta/events.jsonl")`; count events with `at` ≥ session start; every node processed in Step 2 must have ≥1 event (transition/note/update). Print any processed node missing events → audit FAILS loudly if any; do not proceed until fixed.

- [ ] **Step 5: Final drift check + commit**

Re-run `wg_check_drift` → exit 0. Commit store changes + session log:

```bash
git add spike/runs/phase1/sed/specs spike/runs/review/sed-session-1.md
git -c user.name=sensei -c user.email=sensei@local commit -m "review(session-1): <N> sed items decided, fidelity spot-check recorded"
```

- [ ] **Step 6: Exit evidence**

Append to `docs/superpowers/specs/2026-12-06-wagui-phase2-design.md` acceptance section (or session log): processed count ≥ 50, event audit result, fidelity sample result, drift check result. Design acceptance: "one real review session processes ≥50 under_review items with a complete event log; drift alerts trigger correctly when code changes" — drift triggering is proven by Task 2/3/5 automated tests (changed/moved/missing) + Task 3 negative smoke.

---

## Execution notes

- Task order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10. Tasks 4–6 depend on core rebuild (`cd packages/core && pnpm build`) after Tasks 1/2/6. Task 10 needs the owner present (manual session).
- Task 3 smoke uses the real sed store + sed checkout (`spike/targets/sed/sed`); the negative smoke copies the store to /tmp and mutates a source file there — never mutate `spike/targets/` in place.
- If the MCP transport is unavailable during Task 10, drive the same calls through `pnpm exec tsx` scripts against the built core — same store API, same events.
- Rollback: Tasks 1–6 are additive code (revert commits); Task 7 is git-tracked state (revert commit); Task 10 decisions are event-logged and reversible via `transition` back to `under_review` where legal.
