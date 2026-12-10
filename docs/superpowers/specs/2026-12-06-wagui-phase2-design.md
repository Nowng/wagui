# Phase 2 Design — Collaborative review + coverage/drift gates

Status: DRAFT — pending owner approval
Date: 2026-12-06
Branch: phase2-collab-review (off phase1-mvp f33ed7f)
Depends on: docs/superpowers/specs/2026-12-06-wagui-design.md §10 Phase 2

## Intent & rationale

Phase 1 mined 336 spec nodes (sed 203 + cJSON 133), all under_review, all citations
mechanically verified. But nothing is human-confirmed yet, there is no mechanical
answer to "does the spec set cover the code?", and nothing detects when the cited
code changes. Phase 2 makes review a first-class workflow and adds the two gates
(coverage, drift) that Phase 3/4 derivation and implementation loops require.

## Goals

1. `wg-spec` skill: agent pre-screens and pre-classifies; human reviews via prompt
   dialogue or by reading markdown; all decisions recorded through the store API
   with a complete event log. Includes greenfield entry (human-authored specs).
2. Coverage: a code-graph denominator and a `wg_coverage` tool reporting which
   functions/macros lack specs.
3. Drift: `wg_check_drift` detects evidence-code changes via digest comparison,
   CI-usable with an exit code.
4. Fidelity spot-checks: mechanical sampling + LLM-judge faithfulness rating +
   human adjudication, results recorded as note review events.
5. Spec stores become committed repo content (specs are truth; they need diff
   history and persistence).

### Exit criteria (spec §10)

- One real review session processes ≥ 50 under_review items with a complete event
  log (every processed item has ≥ 1 session review event).
- Drift alerts fire correctly for changed code (demonstrated by test).

## Non-goals / anti-goals

- No `wg_derive` / `wg-implement` (Phase 3/4). No `wg_budget` ledger (deferred).
- No agent self-confirmation: the state machine keeps this impossible.
- No direct file writes bypassing the store API (iron rule, unchanged).
- No silently dropping uncovered facts — gaps are reported, never hidden.
- No semantic search / embeddings (post-Phase 2).
- No new languages (sed + cJSON only).

## Approaches considered

- **A. Incremental extension (CHOSEN)**: new core modules (coverage, drift,
  fidelity sampling) + 2–3 new MCP tools + `wg-spec` skill playbook, all reusing
  the existing store/verify/scan architecture. Rationale: smallest new surface,
  every Phase 1 mechanism (digests, event log, state machine, FTS) is directly
  reusable; exit criteria are process goals, not architecture goals.
- B. Dedicated review TUI/web UI for the queue. Rejected: host is pi; the owner
  already chose prompt-dialogue/markdown review (m02068); a UI adds surface
  without changing what the human decides.
- C. Split Phase 2 into "gates first, skill later". Rejected: the exit criteria
  couple them — the 50-item review session needs the pre-screen grouping the
  skill produces, and drift validation needs the session's store state.

Fidelity sub-choice: mechanical-only cannot judge semantics; pure-LLM has no
deterministic, auditable sample. Chosen: hybrid — the tool samples deterministically,
the host model judges with full context, humans adjudicate failures; everything
lands in the event log (approved by owner, m02071).

Drift sub-choice: hashing cited line-text directly breaks on line shifts (a
reformat above a function changes every downstream range). Chosen: compare
against re-extracted *facts* (name + range + digest), which is robust to shifts
and reuses the existing scanner.

## Constraints

- Existing packages: `@wagui/core` (tsc build, dist exports), `@wagui/mcp`
  (SDK 1.x, zod raw-shape schemas), pi extension + skill wiring.
- Iron rules of the main spec §6/§8 (store-only writes; confirmed gate; unknown
  discipline; mined items enter under_review only).
- TDD (vitest); docs/comments in American English; chat in Traditional Chinese.
- Markdown spec files stay human-readable (frontmatter + body).

## Owner-decided "how"

- Review interaction: agent pre-screens/pre-classifies; human reviews through
  prompt dialogue OR reads the markdown files for full detail (m02068).
- Fidelity: sampling + LLM judge + human adjudication; judge results recorded as
  note events (m02071).
- Spec stores committed to the repo starting Phase 2 (m02071); facts/ stay
  gitignored (regenerable derived cache).
- The 50-item exit session runs on the sed store first, cJSON second (m02071).

## Design

### 1. Coverage (`packages/core/src/verify/coverage.ts` → `wg_coverage`)

- Denominator: function and macro facts from the module scan (include facts are
  dependency evidence, not coverage units; annotations likewise).
- A fact is *covered* when ≥ 1 spec node cites the exact `(path, startLine,
  endLine)` range of that fact (same matching rule as digest backfill).
- Report shape: `{ denominator, covered, uncovered: [{id?, path, kind, name,
  startLine, endLine}], byModule: {mod: {covered, total}} }`. Facts without an
  owning spec get no synthetic id — they are gaps, listed verbatim.
- MCP tool `wg_coverage { root, module?, kind? }` returns the report as JSON.

### 2. Drift (`packages/core/src/verify/drift.ts` → `wg_check_drift`)

- `checkDrift(store, repoRoot)`:
  1. Incremental scan (sha256 mtime/size cache) → current fact set per file.
  2. For each spec node source `(file, range, digest)`:
     - fact found at the cited range with equal digest → clean;
     - same file, digest differs → `changed`;
     - range no longer holds a matching fact but a same-name fact exists in the
       file → `moved` (report old and new ranges);
     - file gone / no fact anywhere in it → `missing`.
  3. Return `{ clean: n, drift: [{specId, path, kind, oldRange, newRange?,
     oldDigest?, newDigest?}] }`.
- Nodes whose sources have empty digests (greenfield placeholders) are reported
  as `unverifiable`, never as clean.
- CLI wrapper `packages/core/scripts/wg-check-drift.ts` for CI: exit 0 clean,
  1 drift found, 2 error. MCP tool `wg_check_drift { root }` returns the same
  JSON payload.

### 3. Fidelity spot-check (`wg_verify_citations` extension + wg-spec playbook)

- `wg_verify_citations` gains optional `{ sample?: number, ids?: string[] }`:
  - deterministic stratified sample (by module, then confidence band), seeded by
    store root + day so reruns are stable;
  - returns sampled node ids + their sources — the *mechanical* half.
- The *judgment* half runs in the host model per the wg-spec playbook: for each
  sampled node read the cited code and the spec body, rate
  `faithful | partial | unfaithful` + one-line rationale; record via
  `wg_spec_note` (event action `note`).
- `unfaithful` → flagged for human adjudication in the next review session; the
  human decides edit / reject (→ `unknown`) / delete.
- Sampling default: 10% of under_review nodes, minimum 20 per session.

### 4. `wg-spec` skill (`skills/wg-spec/SKILL.md`)

Playbook (host model drives, tools only for writes):

1. **Queue**: `wg_store_open` + `wg_spec_query {status: "under_review"}`.
2. **Pre-screen** (agent): group by module/type; for each item emit a compact
   report — id, title, one-line evidence excerpt, confidence, suggested action
   (`confirm` / `needs-edit` / `reject` + reason). Report written to
   `spike/runs/review/<target>-prescreen-<date>.md` and committed.
3. **Review loop** (human): owner either works through the report in dialogue or
   reads the spec markdown files directly. The agent never decides; it applies.
4. **Decisions** (agent applies, human confirms in-thread):
   - confirm → `wg_spec_transition {to: "confirmed"}` (gated: all sources must
     verify — mined nodes qualify);
   - needs-edit → `wg_spec_upsert` with corrected fields (auto `edit` event);
   - reject → `wg_spec_transition {to: "unknown"}` + note with the reason
     (unknown = rework pool; keeps unknown discipline, never silent delete);
   - delete → `deleted` only with successor edge + review event (state machine).
5. **Close**: verify every processed item gained ≥ 1 session event
   (`readEvents` audit); print session summary (counts by action).

Greenfield entry: same tools — human dictates, agent authors node + citations,
item enters `under_review` like any mined one (no self-confirm path).

### 5. Repo / store changes

- `.gitignore`: stop ignoring `spike/runs/*/specs/` (commit spec markdown +
  `_meta/graph.json`); keep `facts/` and `specs/_meta/index.db` ignored (both
  are regenerable derived caches — `rebuildIndex()` recreates the DB).
- Commit existing sed + cJSON stores as-is (336 files) — they are Phase 1
  deliverables and the review baseline.
- Pre-screen reports committed under `spike/runs/review/`.

### 6. Acceptance (mapped to exit criteria)

- Drift test (automated): fixture repo with two spec sources; mutate one cited
  function body in the working tree; `checkDrift` reports exactly that specId as
  `changed`; revert; clean. Plus a line-shift case → `moved`.
- Coverage test (automated): fixture where 1 of 3 facts is cited → uncovered
  list has exactly the other two.
- Fidelity test (automated): `wg_verify_citations {sample}` is deterministic
  (same seed → same ids) and stratified across statuses/modules.
- Review session (manual, with owner): ≥ 50 sed items processed; event log audit
  passes; this session is the exit evidence, recorded in verify-log.

## Left to the plan/builder

- Exact zod schemas and tool wiring for `wg_coverage` / `wg_check_drift`;
- stratified-sample algorithm details and seed policy;
- pre-screen report template (columns/ordering);
- CLI packaging for the drift exit code;
- test fixture layout.

## Risks

- Digest stability across formatters: mitigated by fact-level comparison (not
  raw line hashing); residual risk documented in verify-log.
- Review fatigue over 336 items: pre-screen grouping + confidence ordering +
  reject→unknown rework pool keep sessions bounded; the 50-item exit criterion
  is explicitly a pilot, not full clearance.
- `moved` detection false negatives after large reshuffles: same-name lookup is
  per-file; cross-file moves fall through to `missing` (conservative, visible).