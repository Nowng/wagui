---
name: wg-spec
description: Collaboratively review, mine, and confirm wagui spec items — process the under_review queue, report coverage/drift/fidelity, and record human decisions through the store. Use when the user asks to review specs, confirm mined items, check coverage or drift, or run a fidelity spot-check.
---

# wg-spec

Playbook for collaborative spec review with a human partner. The agent pre-screens and pre-classifies; the human decides. All writes go through the store API (`wg_` tools) — never edit `specs/` files directly.

## Playbook

1. **Queue.** `wg_store_open {root}` first. Then `wg_coverage` (what function/macro facts lack spec citations — it auto-scans via `wg_scan` when the facts file is missing) and `wg_spec_query {status: "under_review"}` grouped by module; sort the queue by `confidence` ascending — the least certain items get human attention first. During per-item dialogue, `wg_spec_get {id}` shows the full node and `wg_spec_search {query}` finds related nodes by keyword.

2. **Pre-screen.** Read each queued item's evidence (the cited code at `path:startLine-endLine`) and produce a committed report at `<cwd>/spike/runs/review/<target>-prescreen-<date>.md` — `<cwd>` is the working directory where the agent was started (e.g. working directory `abc` → `abc/spike/runs/review/...`); never write the report outside it. Per item record: id, title, evidence excerpt, recommendation — `confirm` / `needs-edit` / `reject` / `delete` — plus a one-line rationale. The report is the human's reading material; keep it honest, no recommendation without evidence.

3. **Review.** Two modes, human's choice:
   - **Dialogue**: walk items one by one — show evidence + rationale, ask for a decision.
   - **Markdown**: the human reads the pre-screen report directly and marks decisions.

   Fidelity spot-checks: `wg_verify_citations {root, sample: 20}` returns a deterministic stratified sample (same ids for the same root and UTC day). The host model reads the cited code against the spec text, rates faithfulness, and the human adjudicates disagreements. Record each judgment via `wg_spec_note` (action `"note"`).

4. **Decisions** (store API only — iron rule):
   - **confirm** → `wg_spec_transition {id, to: "confirmed"}`. The state machine enforces that all sources are citation-verified; a rejection reason comes back verbatim if not.
   - **needs-edit** → `wg_spec_upsert` with the revised node (same id); the store appends an `edit` review event.
   - **reject** → `wg_spec_transition {id, to: "unknown"}` + `wg_spec_note` explaining why. (`under_review` → `unknown` is legal without a successor edge; the item keeps the unknown discipline — `sources: []`, never silently dropped.)
   - **delete** → `wg_spec_transition {id, to: "deleted"}` requires a `supersedes` edge to a successor node + an explanatory note, or the store refuses.

   Gated shortcut for the two common decisions: `wg_review_queue {root, status: ["under_review"]}` lists the queue, and `wg_review_submit {root, specId, decision: "confirm" | "reject", reviewer, note}` applies a decision in one gated call — confirm transitions to `confirmed` only when every cited source exists on disk with a matching digest; reject transitions to `unknown` and requires a note with the reason. Each decision is recorded as a review event in the audit log. The manual `wg_spec_transition` / `wg_spec_note` flow above stays the way for needs-edit, delete, and any other transition.

5. **Close.**
   - Run `wg_check_drift` before and after any code changes; a non-clean report means specs cite stale code — fix citations or re-mine before confirming.
   - Event-log audit: `readEvents(<storeRoot>/specs/_meta/events.jsonl)` must show ≥ 1 session event per processed item (transitions, notes, edits). If an item has no event, the session is incomplete and must not be reported as done.

## Rules

- `wg_reverse_report {root}` summarizes the store (counts, unknown ids, citation passRate) at any point in a session.
- Never transition anything to `confirmed` without a human decision this session; never self-confirm mined items.
- Never write `specs/` files directly — `wg_spec_upsert` / `wg_spec_transition` / `wg_spec_link` / `wg_spec_note` only.
- Unknown discipline: items that cannot be grounded stay `unknown` with empty sources; they appear in every report, never filtered.
- Edges only to node ids that exist in the store.
- If a tool returns an error, surface it verbatim; do not retry by writing files around the store.
- The spec store is tracked in git (design §5): commit review sessions so decisions are diffable. `facts/` and `index.db` stay out of git.
- All generated artifacts (reports, ledgers, run directories) go under the current working directory where the agent was started — never outside it (e.g. never inside the wagui package). Paths like `spike/runs/...` in these docs are always cwd-relative.