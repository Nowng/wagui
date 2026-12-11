---
name: wg-reverse-run
description: Orchestrated reverse-engineering run — scan, plan, batch-mine, citation-gate, pre-screen, human decision, close. Use when the user asks to mine/reverse a codebase with the orchestrator.
---

# wg-reverse-run

Orchestrated pipeline for a resumable, budget-visible reverse-engineering run.
Complements `wg-reverse` (single-pass mining): this skill drives the whole run
with a checkpoint ledger and hard gates between steps.

## Playbook

1. **Open** `wg_store_open` (root = spec store dir, sourceRoot = repo). If
   `<storeRoot>/facts/facts.json` is missing, run `wg_scan` (incremental) to
   produce it. All citations come from scanned facts — never from memory.
2. **Plan** `tsx spike/scripts/plan-mining.ts <storeRoot> --out <runDir>/plan.json`.
   Default batch size 40 — never raise above 40 without the owner saying so.
   The plan is deterministic: the same (store, facts) always yields the same
   batches, so a resumed run never re-mines decided items.
3. **Ledger** `tsx spike/scripts/checkpoint.ts init <cwd>/.wagui/checkpoints/<runId> --run-id <runId> --target <name> --source-root <p> --store-root <p> --plan <plan.json>`.
   If `init` throws `ledger exists: <dir>`, the run is a RESUME:
   `checkpoint.ts status <dir>` → continue at the first batch with
   `decided: "pending"`. Never re-mine batches already recorded.
4. **Per batch** (one at a time, ≤ 40 items):
   a. Read each batch item's cited range from the source file (read tool with
      offset/limit — read the WHOLE function/macro, plus surrounding context
      when the fact range is a fragment).
   b. Draft SpecNodes: `status: "under_review"`, `digest: ""` on every source;
      sources cite the fact's EXACT `path`/`startLine`/`endLine` (never
      adjusted); id namespace = target prefix; items with no grounding become
      `unknown` with `sources: []` — never dropped.
   c. Write the batch JSON, upsert:
      `tsx spike/scripts/upsert-candidates.ts <storeRoot> <sourceRoot> <batch.json> --facts <facts.json>`
      — any `failed` entry means the citation didn't match a fact: fix the
      range and re-run; never edit digests by hand.
   d. Gate: `tsx spike/scripts/verify-store.ts <storeRoot> <sourceRoot> --ids <new ids>`
      must exit 0 (rate 1.0) before the batch is presented.
   e. Report: `tsx spike/scripts/prescreen-report.ts <storeRoot> --out <runDir>/review/<target>-batch<N>.md`;
      present the batch to the owner (item count, modules, any flagged quirks).
   f. Decision: the owner confirms/edits/rejects (dialogue or report
      checkboxes). Apply ONLY after an explicit decision:
      `wg_spec_transition <id> confirmed|<reject target>` by `owner-session-1`;
      tick the report checkboxes.
   g. Record: `tsx spike/scripts/checkpoint.ts record <dir> --index <N> --mined <k> --verified true --decided confirmed|rejected --note "..."`.
5. **Close** (after the last batch):
   `tsx spike/scripts/close-run.ts <storeRoot> <sourceRoot> --sample 20 --seed <runId>`
   → append its markdown to `<cwd>/spike/runs/review/<target>-session-N.md`; then
   commit specs + report + log.
6. **Budget visibility**: `checkpoint.ts status` after every batch; surface
   totals to the owner when asked or when a run exceeds ~10 batches without a
   decision.

## Rules

Iron rules (spec §6/§8):

- Mined items enter `under_review` only; `confirmed` is a human decision
  applied via store API only.
- Never write `specs/` outside the store API.
- Unknown discipline — items with no grounding are kept and reported, never
  dropped.
- Digests are never invented, only backfilled from facts.
- Batch cap: ≤ 40 items per mining batch (agent output-limit lesson).
- Surface tool errors verbatim; never write files around the store.
- All generated artifacts (reports, ledger dirs, run dirs) live under the current working directory where the agent was started (`<cwd>`), never outside it (e.g. never inside the wagui package). `spike/scripts/...` commands run from the wagui package root and take absolute paths as arguments.