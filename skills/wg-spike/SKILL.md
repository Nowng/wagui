---
name: wg-spike
description: Run the wagui Phase 0 spike — drive EARS candidate generation from extracted source facts and verify citations. Use when working in the wagui repo spike or testing the extraction-to-spec pipeline.
---

# wg-spike (Phase 0)

This skill drives the Phase 0 spike pipeline manually, against the host model.
No `wg_*` tools exist yet — they land in Phase 1+.

## Pipeline

1. **Extract facts** from a target source file:

   ```bash
   pnpm exec tsx spike/scripts/extract.ts <sourceDir> <repoRoot> --out <facts.json>
   ```

2. **Generate EARS candidates**: feed the model the prompt at
   `spike/prompts/ears-candidates.md` plus the facts JSON. The model emits
   candidates that cite `path`/`startLine`/`endLine` verbatim from facts;
   `digest` MUST be an empty string (the verifier backfills it).

3. **Verify citations**:

   ```bash
   pnpm exec tsx spike/scripts/verify.ts <candidates.json> <repoRoot> --backfill-digest <facts.json>
   ```

   Pass rate must be ≥ 90% for the spike go decision (see `spike/REPORT.md`).

## Rules

- Never invent digests, line ranges, or file paths.
- Keep candidates whose sources are unknown (`sources: []`) — unknown
  discipline matters more than a clean pass rate.
- Reference rounds live under `<cwd>/spike/runs/<date>/<target>/` — the working directory where the agent was started, never inside the wagui package.
- All generated artifacts (facts, candidates, run rounds) stay under the current working directory; `spike/scripts/...` commands run from the wagui package root and take absolute paths as arguments.