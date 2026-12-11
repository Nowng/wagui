# Phase 3a-1: Orchestrated Reverse Run (wg_reverse_run) Implementation Plan

> **Status: COMPLETE** — executed without per-step checkbox tracking; boxes below were never checked during execution. Evidence: orchestrator playbook shipped as `skills/wg-reverse-run/SKILL.md` and first exercised by the 3a-2 curl portability run.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Script the mechanical half of a reverse-engineering run (mining plan, batch gate, pre-screen report, citation verify, close-out, resume ledger) so an agent session only does semantic work and the human only makes batch decisions.

**Architecture:** Pure logic lands in `packages/core` (TDD, vitest); thin `tsx` CLI wrappers live in `spike/scripts/` (established pattern: import core via relative src paths); the orchestrator itself is a pi skill playbook (`skills/wg-reverse-run/SKILL.md`) that sequences those CLIs with the existing MCP tools.

**Tech Stack:** TypeScript (ESM, Node 22), vitest, zod, tsx, existing `@wagui/core` (SpecStore, computeCoverage, checkCitation, sampleForReview, checkDrift, readEvents).

**Spec:** `docs/superpowers/specs/2026-12-06-wagui-phase3-design.md` §Workstream 3a-1 (this plan covers 3a-1 only; 3a-2 curl run, 3a-3 Python extractor, and 3b dossier get their own plans).

## Global Constraints

- No new runtime dependencies. Tests: vitest, run `pnpm --filter @wagui/core test` (baseline 88 core tests must stay green; full suite 101).
- After ANY core change: `pnpm --filter @wagui/core build` before running mcp tests (stale-dist lesson).
- CLI scripts: `#!/usr/bin/env tsx`, import core via relative src paths (`../../packages/core/src/index.js`), never from `dist/`; parse args from `process.argv` like `spike/scripts/upsert-candidates.ts`.
- Repo docs/comments in American English; commit with `git -c user.name=sensei -c user.email=sensei@local commit`.
- Iron rules (spec §6/§8): mined items enter `under_review` only; `confirmed` is a human decision applied via store API only; never write `specs/` outside the store API; unknown-discipline — items with no grounding are kept and reported, never dropped; digests are never invented, only backfilled from facts.
- Batch cap: ≤ 40 items per mining batch (agent output-limit lesson).

## Review Focus

1. **Plan churn across resume** — same (store, facts) must yield the identical batch plan, or a resumed run re-mines decided items. Pinned by: Task 1 determinism test.
2. **Interrupted ledger write** — a crash mid-`recordBatch` must leave `ledger.json` parseable; resume depends on it. Pinned by: Task 2 atomic-write/reload test.
3. **Oversized batch** — a file with > 40 gaps must chunk, never exceed the cap (output-limit failure mode). Pinned by: Task 1 chunking test.
4. **Unknown-discipline in reports/verifier** — nodes with `sources: []` (status `unknown`) must appear in pre-screen and verify-store as unverified, never be silently skipped. Pinned by: Task 3 + Task 4 tests.
5. **Empty store / fully covered store** — plan-mining with 0 gaps and prescreen/verify/close on stores with 0 under_review items must succeed with empty output, not crash. Pinned by: Task 6 smoke steps.

---

### Task 1: Mining backlog planner (core + CLI)

**Files:**
- Create: `packages/core/src/verify/backlog.ts`
- Create: `packages/core/src/verify/__tests__/backlog.test.ts`
- Create: `spike/scripts/plan-mining.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./verify/backlog.js";` after the coverage export line)

**Interfaces:**
- Consumes: `computeCoverage(facts, nodes, opts?) → CoverageReport` (`packages/core/src/verify/coverage.ts:21`; gaps are uncited fn+macro facts with `{path, kind, name, startLine, endLine}`); `FactNode`, `Source` from `../models/index.js`.
- Produces (Task 6 skill and any later plan rely on these exact names):

```ts
export type MiningItem = { name: string; kind: "function" | "macro"; startLine: number; endLine: number };
export type MiningBatch = { index: number; file: string; items: MiningItem[] };
export type MiningPlan = { batches: MiningBatch[]; totalGaps: number; batchSize: number };
export function planMining(
  facts: FactNode[],
  nodes: Array<{ id: string; sources: Source[] }>,
  opts?: { batchSize?: number }, // default 40
): MiningPlan;
```

Ordering rule (pin exactly): take `computeCoverage(...).gaps`, group by `path`, sort groups by path ascending, within a group sort by `startLine` ascending; chunk each group's items sequentially into batches of ≤ `batchSize` (a file's items may split across batches; a batch NEVER mixes files); `index` is 0-based sequential across the whole plan.

- [ ] **Step 1: Write the failing tests** in `packages/core/src/verify/__tests__/backlog.test.ts`:

```ts
// fixture helper: fnFact(file, name, start) → FactNode {id: `${file}:${start}`, kind: "function", name, file, startLine: start, endLine: start + 4, digest: "d"}
// test "excludes cited facts": one fact cited by a node source with identical path/startLine/endLine → totalGaps 0, batches []
// test "chunks at batchSize": 95 uncited gaps in one file, batchSize 40 → 3 batches, item counts [40, 40, 15], every batch.items.length <= 40
// test "never mixes files": gaps in a.c and b.c → every batch.file is single-valued and equals its items' source file
// test "deterministic": planMining(facts, nodes) deep-equals a second call (JSON.stringify equality)
// test "empty inputs": ([], []) → { batches: [], totalGaps: 0, batchSize: 40 }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @wagui/core test -- backlog`
Expected: FAIL — cannot import `./verify/backlog.js`.

- [ ] **Step 3: Implement `planMining`** in `packages/core/src/verify/backlog.ts` per the ordering rule above (reuse `computeCoverage`; do not re-derive cited-set logic). Add the export line to `packages/core/src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @wagui/core test`
Expected: all pass (88 + 5 new).

- [ ] **Step 5: Write CLI `spike/scripts/plan-mining.ts`**

Usage: `tsx spike/scripts/plan-mining.ts <storeRoot> [--facts <path>] [--batch-size N] [--out <plan.json>]`
Behavior: open store via `SpecStore.open(storeRoot)`; facts default `<storeRoot>/facts/facts.json`, load via `loadFacts`; nodes = `store.list().map((f) => f.node)`; print `JSON.stringify(plan, null, 2)` to stdout (and write to `--out` when given). Exit 2 on missing args with usage line (mirror `upsert-candidates.ts` arg style).

- [ ] **Step 6: Smoke-verify the CLI**

Run: `tsx spike/scripts/plan-mining.ts spike/runs/phase1/sed`
Expected: exit 0, valid `MiningPlan` JSON (sed is fully mined — expect small or zero `totalGaps`; do not assert a specific count).
Then: `pnpm --filter @wagui/core build` (dist fresh for mcp).

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/verify/backlog.ts packages/core/src/verify/__tests__/backlog.test.ts packages/core/src/index.ts spike/scripts/plan-mining.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): mining backlog planner + plan-mining CLI (phase 3a-1)"
```

---

### Task 2: Run checkpoint ledger (core + CLI)

**Files:**
- Create: `packages/core/src/run/ledger.ts`
- Create: `packages/core/src/run/__tests__/ledger.test.ts`
- Create: `spike/scripts/checkpoint.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./run/ledger.js";`)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces (Task 6 skill relies on these exact names):

```ts
export type BatchRecord = {
  index: number;
  mined: number;            // items upserted from this batch
  verified: boolean;        // verify-store rate hit 1.0 for this batch's ids
  decided: "pending" | "confirmed" | "rejected";
  note?: string;
  at: string;               // ISO timestamp
};
export type RunLedger = {
  runId: string; target: string; sourceRoot: string; storeRoot: string;
  planPath?: string; createdAt: string; updatedAt: string;
  batches: BatchRecord[];
  totals: { mined: number; verified: number; confirmed: number; rejected: number };
};
export function initLedger(dir: string, input: { runId: string; target: string; sourceRoot: string; storeRoot: string; planPath?: string }): RunLedger;
export function loadLedger(dir: string): RunLedger;
export function recordBatch(dir: string, record: BatchRecord): RunLedger;
export function ledgerStatus(dir: string): { total: number; mined: number; verified: number; decided: number; pending: number };
```

Persistence: single `<dir>/ledger.json`, written atomically (write `<dir>/ledger.json.tmp` then `renameSync`, same pattern as `SpecStore` markdown writes at `packages/core/src/store/store.ts:124-127`). `initLedger` throws `Error("ledger exists: " + dir)` when the file exists (resume path is `loadLedger`/`recordBatch`). `recordBatch` upserts by `record.index`, recomputes `totals` from the full batch list, bumps `updatedAt`. `ledgerStatus`: `total` = batches recorded, `decided` = batches with decided ≠ "pending", `pending` = the rest.

- [ ] **Step 1: Write the failing tests** in `packages/core/src/run/__tests__/ledger.test.ts` (use `mkdtempSync(join(tmpdir(), "wagui-ledger-"))`):

```ts
// "init creates and round-trips": initLedger → ledger.json exists, loadLedger deep-equals return, totals all 0, batches []
// "double init throws": second initLedger throws /ledger exists/
// "load missing throws": loadLedger on empty dir throws
// "recordBatch upserts by index and recomputes totals": record {index:0,mined:10,verified:true,decided:"pending"} then {index:0,mined:10,verified:true,decided:"confirmed"} then {index:1,...rejected} → batches.length 2, totals {mined:20,verified:2,confirmed:10,rejected:<n>}
// "atomic reload": after each recordBatch, JSON.parse(readFileSync(ledger.json)) parses and .tmp no longer exists
// "ledgerStatus counts": two pending + one confirmed → {total:3, decided:1, pending:2, ...}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @wagui/core test -- ledger`
Expected: FAIL — cannot import `./run/ledger.js`.

- [ ] **Step 3: Implement `ledger.ts`** per the Interfaces block; add the export line to `packages/core/src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @wagui/core test`
Expected: all pass.

- [ ] **Step 5: Write CLI `spike/scripts/checkpoint.ts`**

```
tsx spike/scripts/checkpoint.ts init <dir> --run-id <id> --target <name> --source-root <p> --store-root <p> [--plan <p>]
tsx spike/scripts/checkpoint.ts record <dir> --index <n> --mined <k> --verified <true|false> --decided <pending|confirmed|rejected> [--note <s>]
tsx spike/scripts/checkpoint.ts status <dir>
```

Print the resulting ledger (init/record) or status JSON (status); exit 2 + usage on bad args; unknown subcommand → usage, exit 2.

- [ ] **Step 6: Smoke-verify the CLI** in a temp dir:

```bash
D=$(mktemp -d); tsx spike/scripts/checkpoint.ts init "$D" --run-id smoke --target smoke --source-root /tmp --store-root /tmp
tsx spike/scripts/checkpoint.ts record "$D" --index 0 --mined 5 --verified true --decided confirmed
tsx spike/scripts/checkpoint.ts status "$D"
```

Expected: init prints ledger JSON; record updates totals; status shows `{total:1, mined:5, verified:1, decided:1, pending:0}`.

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/run spike/scripts/checkpoint.ts packages/core/src/index.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): run checkpoint ledger + checkpoint CLI (phase 3a-1)"
```

---

### Task 3: Pre-screen report renderer (core + CLI)

**Files:**
- Create: `packages/core/src/verify/prescreen.ts`
- Create: `packages/core/src/verify/__tests__/prescreen.test.ts`
- Create: `spike/scripts/prescreen-report.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./verify/prescreen.js";`)

**Interfaces:**
- Consumes: `SpecNode` (`packages/core/src/models/spec.ts:66` — fields id/type/ears/status/nature/origin/confidence/title/sources/edges/review).
- Produces:

```ts
export function renderPrescreenReport(nodes: SpecNode[], opts?: { status?: Status }): string;
```

Format rule: mirror the established hand-made report `spike/runs/review/cjson-prescreen-2026-12-06.md` — read that file first and reproduce its structure programmatically: title line, metadata bullets (item count, date), a per-module summary table (module = basename of first source path, or `.` when no sources; columns items/confirm-pending), then one section per module with per-item blocks:

```
- [ ] `<id>` — <title>
  - evidence: <path>:<start>-<end>, <path>:<start>-<end> (confidence <n>)
```

Items with `sources: []` render evidence as `(no sources — unknown)` and are NEVER omitted (unknown discipline). Checkbox is `- [ ]` for every item (ticking is the human's act, done by the agent only after an explicit owner decision). `opts.status` filters nodes by status; default renders all given nodes as-is (CLI does the filtering).

- [ ] **Step 1: Write the failing tests** in `packages/core/src/verify/__tests__/prescreen.test.ts`:

```ts
// fixture node builder: node(id, opts) → SpecNode with status "under_review", type "impl-note", ears null, nature "technical", origin "inferred", confidence 0.7, sources as given, edges [], review []
// "renders every item with evidence": two nodes (one with 2 sources) → output contains both ids, both `path:start-end` evidence strings, and exactly 2 "- [ ]" checkboxes
// "unknown nodes are kept": node with status "unknown", sources [] → id appears, "(no sources — unknown)" appears
// "summary table counts": two nodes on same file + one on another → table rows per module with correct item counts
// "status filter": renderPrescreenReport([under, confirmed], {status:"under_review"}) contains only the under_review id
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @wagui/core test -- prescreen`
Expected: FAIL — cannot import.

- [ ] **Step 3: Implement `renderPrescreenReport`**; add export line to `packages/core/src/index.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @wagui/core test`
Expected: all pass.

- [ ] **Step 5: Write CLI `spike/scripts/prescreen-report.ts`**

Usage: `tsx spike/scripts/prescreen-report.ts <storeRoot> [--status under_review] [--out <report.md>]`
Behavior: `SpecStore.open(storeRoot)`; nodes = `store.list().map((f) => f.node)`, filtered by `--status` (default `under_review`); print report to stdout or write `--out`.

- [ ] **Step 6: Smoke-verify**

Run: `tsx spike/scripts/prescreen-report.ts spike/runs/phase1/sed`
Expected: exit 0; sed has 0 under_review → report with zero item blocks (header + empty summary only), no crash.

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/verify/prescreen.ts packages/core/src/verify/__tests__/prescreen.test.ts packages/core/src/index.ts spike/scripts/prescreen-report.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(core): pre-screen report renderer + CLI (phase 3a-1)"
```

---

### Task 4: Store citation verifier (CLI only)

**Files:**
- Create: `spike/scripts/verify-store.ts`

**Interfaces:**
- Consumes: `checkCitation(citation: Citation, repoRoot: string) → CitationCheck {citation, ok, reason?}` (`packages/core/src/verify/citations.ts:19`); `SpecStore`; `Source` (path/startLine/endLine/digest — note `SourceSchema` requires non-empty digest, so store nodes always carry digests).
- Produces: CLI contract used by Task 6's batch gate.

- [ ] **Step 1: Write `spike/scripts/verify-store.ts`**

Usage: `tsx spike/scripts/verify-store.ts <storeRoot> <repoRoot> [--ids <id1,id2,...>]`
Behavior: open store; nodes = full list or `--ids` subset; for each node run `checkCitation(source, repoRoot)` over every source; nodes with zero sources are reported as `unverified` and never dropped (unknown discipline). Print JSON `{ checked, passed, unverified, failed: [{ id, path, startLine, endLine, reason }], rate }` where `rate = passed / (passed + failed)` (1 when no failed and checked > 0; 0 when checked is 0... pin: `checked === 0 → rate: 1` so an empty `--ids` gate passes trivially). Exit 1 when `failed.length > 0`, else 0.

- [ ] **Step 2: Smoke-verify on the sed store**

Run: `tsx spike/scripts/verify-store.ts spike/runs/phase1/sed spike/targets/sed/sed`
Expected: exit 0, `rate: 1`, `failed: []`, `unverified: 0` (Phase 2 closed with drift clean and fidelity 20/20 — every sed citation digest-matches).

- [ ] **Step 3: Smoke-verify the unknown path**

Run: `tsx spike/scripts/verify-store.ts spike/runs/phase1/sed spike/targets/sed/sed --ids <an-id-with-no-sources-if-any>` — sed has no unknown-status nodes; instead verify the code path by running with `--ids nonexist.id` and confirming it exits 0 with `checked: 0, rate: 1` (no crash on empty selection).

- [ ] **Step 4: Commit**

```bash
git add spike/scripts/verify-store.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(scripts): verify-store citation gate CLI (phase 3a-1)"
```

---

### Task 5: Close-run script (CLI only)

**Files:**
- Create: `spike/scripts/close-run.ts`

**Interfaces:**
- Consumes: `sampleForReview(nodes, {sample?, seed?}) → {ids, seed, requested}` (`packages/core/src/verify/fidelity.ts:50`); `checkCitation`; `readEvents(logPath) → StoreEvent[]` (`packages/core/src/store/events.ts:22`, event fields `{at, specId, action, by, note?, from?, to?}`); `checkDrift(nodes, facts, repoRoot) → {clean, unverifiableIds, drift}` (`packages/core/src/verify/drift.ts:17`); `loadFacts`.
- Produces: CLI contract used by Task 6's close step; session-log markdown appended by the agent.

- [ ] **Step 1: Write `spike/scripts/close-run.ts`**

Usage: `tsx spike/scripts/close-run.ts <storeRoot> <repoRoot> [--sample N] [--seed S] [--facts <path>] [--out <close.md>]`
Behavior:
1. Fidelity: nodes = `store.list()`; sample = `sampleForReview(nodes, {sample, seed})`; for each sampled id run `checkCitation` over all sources → `fidelityRate`.
2. Event audit: `readEvents(join(storeRoot, "specs", "_meta", "events.jsonl"))` → `{ totalEvents, transitions: {from→to: count}, stillUnderReview }` (stillUnderReview from `store.counts().byStatus.under_review`).
3. Drift: `checkDrift(nodes, facts, repoRoot)` (facts default `<storeRoot>/facts/facts.json`).
4. Print (or `--out`) a markdown section headed `## Closing verification — <date>` with the three results, mirroring the format already in `spike/runs/review/cjson-session-1.md`.
Exit 0 only when `fidelityRate === 1`, `drift.drift.length === 0`, and `drift.unverifiableIds.length === 0`; else exit 1 and print failing ids.

- [ ] **Step 2: Smoke-verify on the sed store**

Run: `tsx spike/scripts/close-run.ts spike/runs/phase1/sed spike/targets/sed/sed --sample 20 --seed plan-smoke`
Expected: exit 0; output contains `rate 1.0`-equivalent fidelity numbers, `drift` empty, unverifiable 0.

- [ ] **Step 3: Commit**

```bash
git add spike/scripts/close-run.ts
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(scripts): close-run fidelity+audit+drift CLI (phase 3a-1)"
```

---

### Task 6: Orchestrator skill `wg-reverse-run`

**Files:**
- Create: `skills/wg-reverse-run/SKILL.md`

**Interfaces:**
- Consumes: every CLI from Tasks 1–5 with the exact flags pinned above; MCP tools `wg_store_open`, `wg_scan`, `wg_spec_transition` (packages/mcp/src/server.ts); existing `spike/scripts/upsert-candidates.ts` (`<storeRoot> <sourceRoot> <candidates.json> --facts <facts.json>` — exact-match digest backfill, item fails loudly when no fact matches).
- Produces: the skill pi loads when the user asks to run a reverse-engineering pass.

- [ ] **Step 1: Write `skills/wg-reverse-run/SKILL.md`**

Frontmatter mirrors `skills/wg-reverse/SKILL.md` (name: `wg-reverse-run`, description: orchestrated reverse run — scan, plan, batch-mine, gate, pre-screen, human decision, close; use when the user asks to mine/reverse a codebase with the orchestrator). Body — numbered playbook:

1. **Open** `wg_store_open` (root = spec store dir, sourceRoot = repo). If facts missing, `wg_scan` (incremental) to produce `<storeRoot>/facts/facts.json`.
2. **Plan** `tsx spike/scripts/plan-mining.ts <storeRoot> --out <runDir>/plan.json` (default batch size 40 — never raise above 40 without the owner saying so).
3. **Ledger** `tsx spike/scripts/checkpoint.ts init <.wagui/checkpoints/<runId>> --run-id <runId> --target <name> --source-root <p> --store-root <p> --plan <plan.json>`. If `init` throws "ledger exists", the run is a RESUME: `checkpoint.ts status <dir>` → first batch with `decided: "pending"` is where to continue; never re-mine batches already recorded.
4. **Per batch** (one at a time, ≤ 40 items):
   a. Read each batch item's cited range from the source file (Read tool with offset/limit — read the WHOLE function/macro, plus surrounding context when the fact range is a fragment).
   b. Draft SpecNodes: `status: "under_review"`, `digest: ""` on every source, sources cite the fact's EXACT `path`/`startLine`/`endLine` (never adjusted); id namespace = target prefix; items with no grounding become `unknown` with `sources: []` — never dropped.
   c. Write batch JSON, upsert: `tsx spike/scripts/upsert-candidates.ts <storeRoot> <sourceRoot> <batch.json> --facts <facts.json>` — any `failed` entry means the citation didn't match a fact: fix the range and re-run; never edit digests by hand.
   d. Gate: `tsx spike/scripts/verify-store.ts <storeRoot> <sourceRoot> --ids <new ids>` must exit 0 (rate 1.0) before the batch is presented.
   e. Report: `tsx spike/scripts/prescreen-report.ts <storeRoot> --out <runDir>/review/<target>-batch<N>.md`; present the batch to the owner (item count, modules, any flagged quirks).
   f. Decision: owner confirms/edits/rejects (dialogue or report checkboxes). Apply ONLY after an explicit decision: `wg_spec_transition <id> confirmed|<reject target>` by `owner-session-1`; tick report checkboxes.
   g. Record: `tsx spike/scripts/checkpoint.ts record <dir> --index <N> --mined <k> --verified true --decided confirmed|rejected --note "..."`.
5. **Close** (after the last batch): `tsx spike/scripts/close-run.ts <storeRoot> <sourceRoot> --sample 20 --seed <runId>` → append its markdown to `spike/runs/review/<target>-session-N.md`; then commit specs + report + log (`git -c user.name=sensei -c user.email=sensei@local commit`).
6. **Budget visibility**: `checkpoint.ts status` after every batch; surface totals to the owner when asked or when a run exceeds ~10 batches without a decision.

Rules section (copy the iron rules verbatim from Global Constraints): under_review only; confirmed human-gated via store API; never write specs/ outside the API; unknown discipline; digests only from facts; batch ≤ 40; surface tool errors verbatim, never write files around the store.

- [ ] **Step 2: Dry-run the toolchain end-to-end on the sed store** (no new mining):

```bash
tsx spike/scripts/plan-mining.ts spike/runs/phase1/sed --out /tmp/p3-smoke-plan.json   # valid JSON
D=$(mktemp -d); tsx spike/scripts/checkpoint.ts init "$D" --run-id dry --target sed --source-root "$PWD/spike/targets/sed/sed" --store-root "$PWD/spike/runs/phase1/sed" --plan /tmp/p3-smoke-plan.json
tsx spike/scripts/checkpoint.ts record "$D" --index 0 --mined 0 --verified true --decided confirmed --note "dry-run"
tsx spike/scripts/checkpoint.ts status "$D"                                            # {total:1, decided:1, pending:0}
tsx spike/scripts/prescreen-report.ts spike/runs/phase1/sed                            # exit 0, empty queue
tsx spike/scripts/verify-store.ts spike/runs/phase1/sed spike/targets/sed/sed          # exit 0, rate 1
tsx spike/scripts/close-run.ts spike/runs/phase1/sed spike/targets/sed/sed --sample 20 --seed dry   # exit 0
```

Expected: every command exit 0; no store files modified (`git status` on the repo shows only the new SKILL.md).

- [ ] **Step 3: Full test suite + build**

Run: `pnpm --filter @wagui/core build && pnpm test`
Expected: core tests green (88 + 9 new = 97), mcp 13/13, total 110.

- [ ] **Step 4: Commit**

```bash
git add skills/wg-reverse-run/SKILL.md
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(skills): wg-reverse-run orchestrator playbook (phase 3a-1)"
```

First real use of the skill is workstream 3a-2 (curl run) — tracked in its own plan, not here.
