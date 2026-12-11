---
name: wg-implement
description: Drive spec-driven implementation phases against a confirmed spec store with oracle gates — run each phase (implement → gates → ledger record), write spec problems back through the store instead of working around them, and commit the run's harness and equivalence reports. Use when executing an implementation plan phase (e.g. Phase 4d sed) whose specs live in a wagui store.
---

# wg-implement

Playbook for spec-driven implementation with a deterministic oracle as the gate. Same lineage as `wg-spec`: the core stays deterministic, the LLM lives only in this skill layer, and every store write goes through the store API. Phases come from the execution plan (4d plan); the store holds the confirmed specs; the reference binary is the oracle.

## Prerequisites

Before the first phase:

1. **Run directory** — a fresh directory for this implementation run (gate reports, ledger, harness output), created under the current working directory (the repo being worked on). Keep it inside the repo run area so artifacts are committable; never write artifacts outside the cwd.
2. **Store path** — the spec store root holding the phase's `confirmed` specs (e.g. `spike/runs/phase1/sed/specs`). Open it through the store API/MCP tools, never by editing files.
3. **Phase list** — the ordered phases from the execution plan, each mapped to the store specs it consumes (query by module/impl grouping).
4. **Reference binary built** — run `implementations/sed/tools/build-reference.sh`; the oracle binary is the ground truth for every gate. Never modify the reference source tree.
5. **Corpus available** — for replay gates, a recorded corpus: `npx tsx scripts/characterize.ts generate --corpus OUT --binary B [--max N] [--seed S]` (bounded + seeded, deterministic) or the testsuite recording (`characterize.ts record`).

## Playbook

1. **Phase start.** Record the phase in the ledger (wagui package's `packages/core/src/run/ledger.ts` API — `initLedger` / `loadLedger` / `recordBatch`; CLI precedent `spike/scripts/checkpoint.ts`; the ledger itself is written under the cwd). List the confirmed specs the phase consumes via the store query tools; read them fully before writing code.

2. **Implement.** Write code against the specs. When a spec is ambiguous, re-read the cited source (the store's `sources` carry `path`/`startLine`/`endLine`); when the spec is *wrong or silent*, stop and follow the failure procedure below — do not guess into the implementation.

3. **Phase gates.** At the end of every phase, run all three, in order:
   - Full test suite: `cd packages/core && pnpm test`.
   - Oracle harness subset: `implementations/sed/tools/run-testsuite.sh --filter <phase glob>` — the phase's official testsuite scripts, classified pass/skip/error/fail.
   - Charlib replay subset: `npx tsx scripts/characterize.ts replay --corpus <corpus> --binary <candidate>` — exit 0 only on full match.
   A phase is **not complete** until all gates are green or the phase is recorded blocked with reasons.

4. **Phase failure procedure.** Diagnose the failure before touching anything:
   - **Spec problem** (contradiction / gap / ambiguity between specs or against oracle behavior) → write it back to the store: transition the affected node to `under_review` + append an event explaining the evidence. Mark the phase **blocked** in the ledger. Never silently work around a spec problem — the store is the single source of truth and the human decides.
   - **Pure implementation bug** → fix the code, re-run all three gates from step 3.
   - Either way, the gate evidence (commands, outputs, classification counts) goes into the phase's ledger record.

5. **Tracking.** One ledger record per phase: specs consumed, gate commands + results, failure dispositions (which spec ids went `under_review`, which bugs fixed). The ledger is the audit trail; the run's reports are derived from it.

6. **Run close.** Commit `implementations/sed/tests/harness-report.json` and the equivalence report (generated in 4e) plus the ledger and gate reports. A run without committed reports did not happen.

## Rules

- Spec writes go through the store API only — never edit `specs/` files directly (same iron rule as `wg-spec`).
- Contradiction → `under_review` + event log, **never silently work around** (design D5 lineage: the core is deterministic, the LLM lives only in the skill layer).
- Implementation code is deterministic and lives in the repo (`packages/`, `implementations/`); anything model-driven stays in this skill layer and never enters the core.
- Gates are non-negotiable per phase: test suite + harness subset + replay subset. Green or blocked — there is no third state.
- The reference binary is read-only ground truth: never patch it, never regenerate the oracle to match the implementation. A gate failure is information, not an obstacle.
- Blocked phases stay blocked until a human resolves the `under_review` items through the store; do not resume a blocked phase on your own judgment.
- Surface tool/script errors verbatim; do not retry by writing files around the store or the ledger.
- Commit run artifacts (reports, ledger) so decisions and gate evidence are diffable in git.
- All generated artifacts (run directories, gate reports, ledger, harness output) live under the current working directory where the agent was started — never outside it (e.g. never inside the wagui package). `spike/scripts/...` and `packages/core/...` references point into the wagui package; pass absolute paths for outputs.