---
name: wg-reverse
description: Reverse-engineer a code repository into a wagui spec store — scan facts, mine EARS spec candidates, verify citations, report. Use when the user asks to reverse, analyze, or document a codebase with wagui.
---

# wg-reverse

Pipeline for turning a repository into verified spec nodes via the wagui MCP server (16 `wg_` tools).

## Playbook

1. **Scan first.** Call `wg_scan` with the repository root. This produces `facts/facts.json` and a summary (fileCount, factCount, byLanguage, byKind). Never skip this step — all citations must come from scanned facts.
2. **Mine candidates.** Read facts, group by file/function, and draft EARS spec candidates (requirement / design-decision / impl-note / test-case / constraint). Every candidate MUST:
   - cite sources **verbatim** from facts: `path`, `startLine`, `endLine` exactly as the fact records them; never invent or adjust line numbers;
   - leave `digest` empty on candidates — the store backfills and verifies digests mechanically;
   - enter as `status: "under_review"` **only**. Never transition anything to `confirmed` yourself; classification is a human decision.
3. **Keep unknown discipline.** Candidates you cannot ground in real code (no matching facts) stay as `status: "unknown"` with `sources: []`. Never drop them, never fabricate sources, never filter them out of reports.
4. **Persist via the store only.** All writes go through `wg_spec_upsert`, `wg_spec_transition`, `wg_spec_link`, `wg_spec_note`. Never write `specs/` files directly.
5. **Report.** Finish with `wg_reverse_report` (counts, unknownIds, citation passRate) and `wg_verify_citations`. Present both numbers to the user; a passRate below 1.0 means citations need fixing before any confirmation.

## Rules

- `wg_store_open` first (root = spec store dir; sourceRoot = the scanned repo when they differ).
- Edges (`satisfies`, `tested_by`, `supersedes`, `derives_from`, `related_to`) only to node ids that exist.
- If a tool returns an error, surface it verbatim; do not retry by writing files around the store.