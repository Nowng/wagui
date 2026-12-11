# Phase 3a-2: GNU curl lib/ Portability Proof — Implementation Plan

> **Status: COMPLETE** — executed without per-step checkbox tracking; boxes below were never checked during execution. Evidence: curl portability proof run recorded — 373 specs confirmed, drift clean (see `README.md` Phase 3 section and `spike/runs/phase3/curl/`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This is an **execution-only** plan: it drives the Phase 3a-1 orchestrator CLIs against a new target; it changes no code under `packages/`.

**Goal:** Prove the reverse-engineering pipeline portability on a real-world, modular, heavily-preprocessor-laden C library by mining a GNU curl `lib/` subset to ≥ 200 cited function/macro facts, at citation fidelity 1.0 and clean drift, ending in a committed verify-log.

**Architecture:** No new code. Reuse the 3a-1 orchestrator toolchain: `spike/scripts/extract.ts` (tree-sitter-c fact extraction), `plan-mining.ts` (backlog → batches), `checkpoint.ts` (resume ledger), `upsert-candidates.ts` (store writes + digest backfill), `verify-store.ts` (citation gate), `prescreen-report.ts` (human review queue), `close-run.ts` (fidelity + audit + drift), plus the `wg-reverse-run` skill playbook and the `wg_store_open` / `wg_coverage` MCP tools. The store is a fresh `SpecStore` under `spike/runs/phase3/curl`.

**Tech Stack:** TypeScript (ESM, Node 22) via `tsx`, `@wagui/core` (SpecStore, computeCoverage, checkCitation, sampleForReview, checkDrift, scanRepo, extractCFacts), `jq`, GNU tar, `curl`.

**Spec:** `docs/superpowers/specs/2026-12-06-wagui-phase3-design.md` §Workstream 3a-2 (lines 59-61, 105, 109). This plan covers 3a-2 only; 3a-3 (Python extractor) and 3b (dossier delivery) get their own plans.

**Execution:** Run on branch `phase3a2-curl` off `main`. This plan file is committed to `main` first; the branch is created at execution start. Merge back to `main` only after owner approval, via the `finishing-a-development-branch` skill. Budget: ~1-2 agent sessions, mostly semantic mining (design line 105).

## Global Constraints

- **Execution-only:** no changes to `packages/core`, `packages/mcp`, or `spike/scripts/*.ts`. If an extractor gap blocks the run (parseFacts validation failure, misnamed fact, ERROR-region recovery), work around it — exclude the affected facts from the subset and record a backlog line in the verify-log — and do NOT patch core mid-run. A core patch needs its own RED→GREEN cycle and an owner notice.
- **Pinned target:** GNU curl **8.23.0** tarball from `https://curl.se/download/curl-8.23.0.tar.xz`. curl.se publishes no `.sha256` sidecar, so record the **locally-computed** sha256 as the pin (Task 1).
- **repoRoot convention:** every CLI takes `repoRoot = spike/targets/curl` (the checkout root, where fact paths like `lib/url.c` resolve). The sed run mis-set this and every citation failed `missing_file`; re-read this line before any `verify-store` / `close-run` call.
- **facts.json format:** the store facts file MUST be the `FactsFile` shape `{generatedAt: string, fileCount: number, facts: FactNode[]}`. `spike/scripts/extract.ts` emits a **raw array** — always wrap it (jq, Task 2 Step 5) before writing to the store facts path. `loadFacts` (`packages/core/src/facts/scan.ts:116`) throws `invalid facts file (missing generatedAt/fileCount/facts)` on an array. `upsert-candidates.ts` accepts both shapes; `plan-mining.ts` and `close-run.ts` do not.
- **Iron rules (spec §6/§8):** mined items enter `under_review` only; `confirmed` is a human decision applied via the store API only; never write `specs/` outside the store API; unknown-discipline — items with no grounding are kept and reported, never dropped; digests are never invented, only backfilled from facts.
- **Batch cap:** ≤ 40 items per mining batch (enforced by `planMining`; never raise it without owner consent — agent output-limit lesson).
- **Exit gate:** ≥ 200 cited function/macro facts (`wg_coverage` covered ≥ 200) AND `close-run` exit 0 (fidelity rate 1.0, drift clean, unverifiable 0).
- Repo docs/comments in American English; commit with `git -c user.name=sensei -c user.email=sensei@local commit`.

### Fallback note (if `extract.ts` fails on curl lib/)

If `extract.ts` throws during `parseFacts` validation or tree-sitter cannot parse a `lib/` file cleanly, fall back to the language-aware `scanRepo` (includes headers, tolerant of ERROR regions). Generate the full-scan facts with a one-liner using an **absolute** import path (the `tsx -e` relative-import lesson), then apply the same jq filter+wrap as Task 2 Step 5 (filtering the `.facts` array):

```
npx tsx -e 'import { scanRepo } from "/mnt/md0/raid0_home/sensei/works/wagui/packages/core/src/index.js"; console.log(JSON.stringify(scanRepo({ repoRoot: "/mnt/md0/raid0_home/sensei/works/wagui/spike/targets/curl", outPath: "/tmp/curl-full-facts.json" }).summary ?? {}));'
```

Record the fallback in the verify-log (it changes `fact.file` path relativity and adds header facts; note any path deviation).

## Review Focus

1. **Facts format mismatch** — an array written to the store facts path silently breaks `plan-mining` / `close-run` (or fails loudly at `loadFacts`). Pinned by: Task 2 Step 6 (jq shape check + `plan-mining` dry run reporting `totalGaps == fnMacro`).
2. **Subset sizing** — too large → unminable in 1-2 sessions; too small → the ≥ 200 gate is unreachable. Pinned by: Task 2 Step 4 selection criterion (cumulative fn+macro ∈ [200, 400], target ~250-320) and Task 3 Step 1 batch-count sanity (≤ ~10 batches).
3. **repoRoot mis-set** — wrong root makes every citation `missing_file` (the sed Task 4 lesson). Pinned by: Task 4 Step d, which gates the **first** batch on `verify-store` rate 1 before any further mining.
4. **Digest hallucination** — a candidate citing a range that matches no extracted fact must fail loudly, never accept an invented digest. Pinned by: Task 4 Step c (`upsert-candidates --facts` requires `failed == []`; iron rule: fix ranges, never hand-edit digests).
5. **Status discipline + rerun safety** — `confirmed` only via owner decision through the store API, and a re-run of an already-decided batch must be idempotent (no status regression). Pinned by: Task 4 Step f (owner-decision-only transitions) and Task 5 Step 2 (idempotent re-run + unchanged status).

---

### Task 1: Fetch and verify GNU curl 8.23.0

**Files:**
- Create (gitignored, under `spike/targets/`): `spike/targets/curl/` (the checkout)
- Create: `spike/targets/curl-8.23.0.tar.xz.sha256.local` (the pin record)

**Interfaces:**
- Produces: `spike/targets/curl/lib/` containing the curl library C sources; `spike/targets/curl/lib/{url,escape,getinfo,transfer,multi}.c` (the design's candidate high-fact files). Tasks 2-6 consume this tree as `repoRoot`.

- [ ] **Step 1: Download the pinned tarball**

Run:
```
cd spike/targets && curl -fLO https://curl.se/download/curl-8.23.0.tar.xz
```
Expected: HTTP 200; `stat -c %s curl-8.23.0.tar.xz` ≈ 2990916 bytes (~3 MB).
Fallback (curl.se unreachable): `git clone --depth 1 --branch curl-8_23_0 https://github.com/curl/curl curl`, then skip Step 2 (no tarball to hash) and note the clone in the verify-log.

- [ ] **Step 2: Record the local sha256 pin**

Run:
```
sha256sum curl-8.23.0.tar.xz | tee curl-8.23.0.tar.xz.sha256.local
```
Expected: a `<hash>  curl-8.23.0.tar.xz` line written to the `.sha256.local` file (curl.se publishes no sidecar; this local record is the pin).

- [ ] **Step 3: Extract and place at the conventional path**

Run:
```
tar -xf curl-8.23.0.tar.xz && mv curl-8.23.0 curl
```
Expected: `spike/targets/curl/lib/` exists.

- [ ] **Step 4: Verify the target shape**

Run:
```
ls curl/lib/*.c | wc -l
for f in url escape getinfo transfer multi; do test -f curl/lib/$f.c && echo "OK lib/$f.c" || echo "MISSING lib/$f.c"; done
```
Expected: ≥ 60 `.c` files under `lib/`; all five candidate files report `OK`. Any `MISSING` → record the deviation and substitute the next-highest-fact `lib/` files during Task 2 selection.

---

### Task 2: Generate the scoped facts.json and open the store

**Files:**
- Create: `spike/runs/phase3/curl/facts/facts.json` (gitignored by `spike/runs/**/facts.json`)
- Create: `spike/runs/phase3/curl/specs/` (the store, via `SpecStore.open`)
- Create (scratch, not committed): `/tmp/curl-lib-facts.json`

**Interfaces:**
- Consumes: `spike/targets/curl/lib/` (Task 1); `spike/scripts/extract.ts <sourceDir> <repoRoot> --out <facts.json>` (emits a raw array of `FactNode`, `fact.file` relative to repoRoot, e.g. `lib/url.c`); `loadFacts` (FactsFile shape only).
- Produces: `spike/runs/phase3/curl/facts/facts.json` in `FactsFile` shape, scoped to the selected `lib/` subset, with ≥ 200 fn+macro facts. Tasks 3-6 consume this exact path.

- [ ] **Step 1: Open the store**

Run (MCP): `wg_store_open` with `{ root: "<repo-abs>/spike/runs/phase3/curl" }`.
Expected: ok; `spike/runs/phase3/curl/specs/` created.
Fallback if the tool schema differs — tsx one-liner with an **absolute** import path:
```
npx tsx -e 'import { SpecStore } from "/mnt/md0/raid0_home/sensei/works/wagui/packages/core/src/index.js"; const s = SpecStore.open("/mnt/md0/raid0_home/sensei/works/wagui/spike/runs/phase3/curl"); console.log(JSON.stringify(s.counts())); s.close();'
```
Expected: prints `{"total":0,...}`.

- [ ] **Step 2: Extract the lib/ facts (raw array)**

Run:
```
npx tsx spike/scripts/extract.ts spike/targets/curl/lib spike/targets/curl --out /tmp/curl-lib-facts.json
```
Expected: exit 0; stderr `wrote N facts to /tmp/curl-lib-facts.json` with N ≥ 500 (curl lib is large); `jq 'type' /tmp/curl-lib-facts.json` → `"array"`.
If `parseFacts` validation throws → apply the **Fallback note** above (scanRepo) and record it.

- [ ] **Step 3: Discover per-file fn+macro counts**

Run:
```
jq '[.[] | select(.kind=="function" or .kind=="macro")] | group_by(.file) | map({file: .[0].file, n: length}) | sort_by(-.n)' /tmp/curl-lib-facts.json
```
Expected: a descending `[{file, n}, ...]` table. Record it (it drives Step 4 selection).

- [ ] **Step 4: Select the high-fact subset (runtime decision, design line 109)**

Start from the five candidates `lib/url.c`, `lib/escape.c`, `lib/getinfo.c`, `lib/transfer.c`, `lib/multi.c`. Add the next-highest-fact `lib/` files (from Step 3) until the cumulative fn+macro count reaches ≥ 250; **stop adding once ≥ 250** (do not pad). Record the selected list, per-file counts, and the cumulative total.
Expected (sanity, Review Focus #2): cumulative fn+macro ∈ [200, 400], ideally 250-320 → expected batch count ≈ Σ ceil(per-file fn+macro / 40), total ≤ ~10 batches. If the cumulative cannot reach 200 even using all of `lib/`, STOP and consult the owner (the target is too small for the gate).

- [ ] **Step 5: Wrap to FactsFile shape and write to the store**

Run. **The array below is only the five mandatory seeds — you MUST replace it with the FULL Step 4 selection (seeds + every file you added). Copying the five verbatim will under-collect and can miss the ≥ 200 gate.**
```
SEL='["lib/url.c","lib/escape.c","lib/getinfo.c","lib/transfer.c","lib/multi.c"]'   # seeds only — REPLACE with the real Step 4 list
jq --argjson sel "$SEL" \
  '{generatedAt: (now|todate), fileCount: ($sel|length), facts: [.[] | select(.file as $f | $sel | index($f))]}' \
  /tmp/curl-lib-facts.json > spike/runs/phase3/curl/facts/facts.json
```
Expected: the file is written. (`fileCount` = selected file count; `loadFacts` only shape-checks it, so this documented deviation from scanRepo's "files-with-a-language" semantics is harmless.)

- [ ] **Step 6: Verify format and counts (pins Review Focus #1)**

Run:
```
jq '{fileCount, factsLen: (.facts|length), fnMacro: ([.facts[] | select(.kind=="function" or .kind=="macro")] | length)}' spike/runs/phase3/curl/facts/facts.json
npx tsx spike/scripts/plan-mining.ts spike/runs/phase3/curl --facts spike/runs/phase3/curl/facts/facts.json > /tmp/curl-plan-dryrun.json
jq '{totalGaps, batchSize, batches: (.batches|length)}' /tmp/curl-plan-dryrun.json
```
Expected: `fnMacro` ≥ 200 (ideally 250-320); the `plan-mining` dry run exits 0 with `totalGaps == fnMacro` (a fresh store cites nothing) and every `batches[].items | length <= 40`. If `plan-mining` throws `invalid facts file`, the wrap in Step 5 produced an array or malformed shape — fix before proceeding.

---

### Task 3: Mining plan + checkpoint ledger

**Files:**
- Create: `spike/runs/phase3/curl/batches/plan.json` (committed)
- Create (gitignored): `spike/runs/phase3/curl/.wagui/checkpoints/curl-3a2-01/ledger.json`

**Interfaces:**
- Consumes: `spike/scripts/plan-mining.ts <storeRoot> [--facts <path>] [--out <plan.json>]` → `MiningPlan {batches: MiningBatch[], totalGaps, batchSize}`; `spike/scripts/checkpoint.ts init|record|status`.
- Produces: `plan.json` (the durable batch list); an initialized ledger for resume. Task 4 consumes both.

- [ ] **Step 1: Generate the mining plan**

Run:
```
npx tsx spike/scripts/plan-mining.ts spike/runs/phase3/curl --facts spike/runs/phase3/curl/facts/facts.json --out spike/runs/phase3/curl/batches/plan.json
```
Expected: exit 0; `totalGaps == Task 2 fnMacro`; batches sorted by path ascending; each `batches[].items.length <= 40`; no batch mixes files. Batch count ≤ ~10 (Review Focus #2).

- [ ] **Step 2: Determinism check (resume stability, pins Review Focus #1 for this run)**

Run:
```
npx tsx spike/scripts/plan-mining.ts spike/runs/phase3/curl --facts spike/runs/phase3/curl/facts/facts.json | jq -S . > /tmp/curl-plan-again.json
jq -S . spike/runs/phase3/curl/batches/plan.json > /tmp/curl-plan-first.json
diff -q /tmp/curl-plan-first.json /tmp/curl-plan-again.json && echo DETERMINISTIC
```
Expected: `DETERMINISTIC` (a resumed run re-derives the identical plan, so decided items are never re-mined).

- [ ] **Step 3: Initialize the checkpoint ledger**

Run:
```
npx tsx spike/scripts/checkpoint.ts spike/runs/phase3/curl/.wagui/checkpoints/curl-3a2-01 init --run-id curl-3a2-01 --target curl --source-root spike/targets/curl --store-root spike/runs/phase3/curl --plan spike/runs/phase3/curl/batches/plan.json
npx tsx spike/scripts/checkpoint.ts spike/runs/phase3/curl/.wagui/checkpoints/curl-3a2-01 status
```
Expected: `init` exit 0; `status` prints `{total: 0, mined: 0, verified: 0, decided: 0, pending: 0}`. (`.wagui/` is gitignored — the ledger stays local by design; resume reads it, not git.)

---

### Task 4: Mine batches (owner-decision loop)

**Files:**
- Create per batch: `spike/runs/phase3/curl/batches/batch-NN.json` (candidates; committed)
- Create per batch: `spike/runs/review/curl-batch-NN.md` (pre-screen report; committed)
- Modify (store API only): `spike/runs/phase3/curl/specs/**`

**Interfaces:**
- Consumes: `plan.json` (Task 3); `skills/wg-reverse-run/SKILL.md` steps 4a-4g (the protocol); candidate JSON format mirroring `spike/runs/phase1/sed/batches/*.json` (read one example first: fields `id` `<module>.<name>`, `type` `impl-note`, `ears` null, `status` `under_review`, `nature` `technical`, `origin` `explicit`, `confidence`, `title`, `sources[{path,startLine,endLine,digest:""}]`, `edges[]`, `review[]`, `body`); `wg_spec_transition` / `wg_coverage` MCP tools.
- Produces: `under_review` → `confirmed` nodes in the store; per-batch candidate + pre-screen artifacts; ledger progress.

Follow `skills/wg-reverse-run/SKILL.md` steps 4a-4g exactly. Candidate `sources` must cite the **exact** `(file, startLine, endLine)` of the `plan.json` item they describe; leave `digest: ""` (backfilled by `--facts`). Batch files are named by module (e.g. `url-a.json`, `escape.json`) per the sed precedent; the `NN` in commands below is the batch index.

- [ ] **Step a: Read the cited ranges** for every item in batch NN (whole function/macro plus surrounding context). This is the semantic work; no scripting.

- [ ] **Step b: Draft candidates** → `spike/runs/phase3/curl/batches/batch-NN.json` (≤ 40 items; one file per batch by construction).

- [ ] **Step c: Upsert + digest backfill (pins Review Focus #4)**

Run:
```
npx tsx spike/scripts/upsert-candidates.ts spike/runs/phase3/curl spike/targets/curl spike/runs/phase3/curl/batches/batch-NN.json --facts spike/runs/phase3/curl/facts/facts.json
```
Expected: exit 0; final JSON `failed == []`. Any `no fact matches source ...` → the cited range matches no extracted fact; fix the range from `plan.json` and re-run. **Never hand-edit a digest** (iron rule).

- [ ] **Step d: Citation gate (pins Review Focus #3)**

Run:
```
npx tsx spike/scripts/verify-store.ts spike/runs/phase3/curl spike/targets/curl --ids <comma-separated new ids from this batch>
```
Expected: exit 0; `rate == 1`; `unverified == 0`. **First batch (NN = 00):** treat as the repoRoot pin — if `rate < 1`, STOP and diagnose `repoRoot`/path relativity before mining anything else.

- [ ] **Step e: Pre-screen report + present to owner**

Run:
```
npx tsx spike/scripts/prescreen-report.ts spike/runs/phase3/curl --status under_review --out spike/runs/review/curl-batch-NN.md
```
Expected: exit 0; the report lists batch NN's items with evidence lines (`path:start-end (confidence n)`).

- [ ] **Step f: Owner decides; apply only explicit decisions (pins Review Focus #5)**

Present `curl-batch-NN.md` to the owner. For each item the owner confirms, apply via `wg_spec_transition` (id → `confirmed`, `by: owner-session-1`, note: `Pre-screen: body matches cited source; digest-verified via upsert --facts.`). Tick the corresponding checkbox in `curl-batch-NN.md`. Then record:
```
npx tsx spike/scripts/checkpoint.ts spike/runs/phase3/curl/.wagui/checkpoints/curl-3a2-01 record --index NN --mined <n> --verified true --decided confirmed --note "batch NN"
```
Expected: `record` exit 0; `status` shows `decided` advancing and `pending` decreasing. Items the owner rejects/edits are handled per the skill (rejected → `superseded`/note; edited → re-present), never auto-confirmed.

- [ ] **Step g: Coverage checkpoint + stop condition**

Every 2 batches, run MCP `wg_coverage` with `{ root: "<repo-abs>/spike/runs/phase3/curl" }` and note the `covered` count.
Expected (stop condition): `covered >= 200` AND all planned batches mined. The subset is sized (Task 2 Step 4) so mining all batches meets the gate; an early stop at `covered >= 200` is allowed — record any unmined planned batches as backlog in the verify-log (Task 6).

- [ ] **Multi-session note:** if the run spans sessions, commit the store state at session end (`git add spike/runs/phase3/curl/specs spike/runs/phase3/curl/batches && git -c user.name=sensei -c user.email=sensei@local commit -m "feat(spike): phase 3a-2 curl mining — batches 00..NN"`). Resume via `checkpoint.ts status` → first `pending` batch; never re-mine a decided item.

---

### Task 5: Convergence — close-run, rerun safety, commit

**Files:**
- Create: `spike/runs/review/curl-close.md` (committed)
- Modify (store API only): none expected (close-run is read-only)

**Interfaces:**
- Consumes: `spike/scripts/close-run.ts <storeRoot> <repoRoot> [--sample N] [--seed S] [--facts <path>] [--out <close.md>]`; `upsert-candidates.ts` (rerun); `wg_spec_get` / `wg_coverage` MCP tools.
- Produces: the closing verification record; the committed store state.

- [ ] **Step 1: Close-run (fidelity + audit + drift)**

Run:
```
npx tsx spike/scripts/close-run.ts spike/runs/phase3/curl spike/targets/curl --sample 20 --seed curl-3a2-01 --facts spike/runs/phase3/curl/facts/facts.json --out spike/runs/review/curl-close.md
```
Expected: exit 0; fidelity rate `1.00` (20 sampled citations verify); drift `{clean: N, unverifiable: 0, driftCount: 0}`; the audit section shows `under_review → confirmed` transitions equal to the decided count and `stillUnderReview == 0`.

- [ ] **Step 2: Rerun safety (pins Review Focus #5)**

Run:
```
npx tsx spike/scripts/upsert-candidates.ts spike/runs/phase3/curl spike/targets/curl spike/runs/phase3/curl/batches/batch-00.json --facts spike/runs/phase3/curl/facts/facts.json
```
Expected: exit 0; final JSON `created == 0` (idempotent). Then MCP `wg_spec_get` on one batch-00 id → `status` is **unchanged** (a `confirmed` node stays `confirmed`). If the re-run regresses or rewrites a decided status, STOP and rule before proceeding (do not paper over it).

- [ ] **Step 3: Record the coverage gate number**

Run MCP `wg_coverage` `{ root: "<repo-abs>/spike/runs/phase3/curl" }` → capture the exact `covered` count (must be ≥ 200). This number goes into the verify-log verbatim (Task 6).

- [ ] **Step 4: Commit the store state**

Run:
```
git add spike/runs/phase3/curl/specs spike/runs/phase3/curl/batches
git -c user.name=sensei -c user.email=sensei@local commit -m "feat(spike): phase 3a-2 curl lib/ mining — <N> nodes, batches 00..NN"
```
Expected: commit ok; `git status` clean except `spike/runs/review/curl-*.md` and the verify-log (Task 6), plus gitignored `facts/` and `.wagui/`.

---

### Task 6: Reporting — verify-log + session log

**Files:**
- Create: `spike/runs/phase3/curl/verify-log.md` (committed)
- Create: `spike/runs/review/curl-session-1.md` (committed; if Task 4/5 did not already create it)

**Interfaces:**
- Consumes: `spike/runs/phase1/sed/verify-log.md` (format template) and `spike/runs/review/cjson-session-1.md` (session-log template); the close-run output (Task 5) and the `wg_coverage` number (Task 5 Step 3).
- Produces: the durable record that closes 3a-2 (design line 105: "each sub-workstream ends with its own commit + verify-log entry").

- [ ] **Step 1: Write the verify-log** mirroring `spike/runs/phase1/sed/verify-log.md` sections:
  - Header bullets: `Date`, `Branch: phase3a2-curl`, `Store root: spike/runs/phase3/curl`, `Source root: spike/targets/curl`, plus the curl 8.23.0 pin (sha256 from Task 1) and the selected `lib/` file list with per-file fn+macro counts (Task 2 Step 4).
  - **Extraction statistics:** lib/ total facts (Task 2 Step 2 N) and the subset fn+macro / include counts (Task 2 Step 6); note whether the scanRepo fallback was used.
  - **Items by status** table: `under_review` (pre-decision), `confirmed`, `total`, against the ≥ 200 gate.
  - **Citations:** `verify-store` rate (1.0), digest-backfill method (`upsert-candidates --facts`, exact `(file,startLine,endLine)` match, unmatched fails loudly).
  - **Coverage + extractor gaps:** the `covered` count (Task 5 Step 3); any parseFacts / misnamed-fact / ERROR-region workarounds as backlog lines.
  - **Exit criteria** table: ≥ 200 cited ✓/✗, fidelity 1.0 ✓/✗, drift clean ✓/✗, rerun-safe ✓/✗.

  Expected: every number is **copied from the Task 5 close-run / wg_coverage output**, not retyped from memory.

- [ ] **Step 2: Write the session log** mirroring `spike/runs/review/cjson-session-1.md`: a baseline entry, one entry per batch (index, mined, decided), and a `## Closing verification — <date>` section reproducing the close-run summary.

- [ ] **Step 3: Commit the reports**

Run:
```
git add spike/runs/phase3/curl/verify-log.md spike/runs/review/curl-*.md
git -c user.name=sensei -c user.email=sensei@local commit -m "docs(spike): phase 3a-2 curl run report — <N> confirmed, rate 1.0, drift clean"
```
Expected: commit ok; working tree clean except gitignored `facts/` and `.wagui/`.

- [ ] **Step 4: Hand off for branch finishing**

Report to the owner: the exit-criteria table, the confirmed count, and any extractor-gap backlog lines. Merging `phase3a2-curl` to `main` is a stop condition requiring owner consent — invoke the `finishing-a-development-branch` skill; do not merge unprompted.