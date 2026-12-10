# Phase 3 Design — Smart Mining, Portability Proof, Delivery Layer

Date: 2026-12-06 · Status: draft for owner approval · Predecessors: `2026-12-06-wagui-design.md` (Phase 1), `2026-12-06-wagui-phase2-design.md` (Phase 2)

## Intent and why

Phases 1–2 proved the pipeline (scan → mine → review → drift → fidelity) on two C projects with 336 confirmed spec items, but every step after `scanRepo` was human-driven: the agent read sources and hand-wrote batch JSON. Phase 3 removes the human from mining while keeping the human as the only decision-maker on `confirmed`, proves the method is not sed/cJSON-specific, and turns the spec corpus into a deliverable artifact humans and future LLMs can use to transform the codebase.

Owner direction (2026-12-06, m02929–m02932): keep all three threads — graph visualization/delivery, smarter mining, method portability — sequenced as workstream 3a (orchestrator + dual-target portability proof) then 3b (delivery layer). Owner approved the (a)+(c) split for portability targets.

## Goals

1. **Orchestrated reverse run** — a repeatable `wg_reverse_run` flow where the agent automates scan → mine → pre-screen → verify → drift, and the human only makes batch decisions.
2. **Portability proof, two layers** — (a) a third C project through the existing tree-sitter-c path at larger scale; (c) a non-C language through the external extractor protocol, which has never been exercised by a real extractor.
3. **Delivery artifact** — a spec dossier (static HTML for humans + markdown for LLMs) generated from a store, packaged for distribution.

## Non-goals

- No semantic-search embeddings, no multi-target queueing (still Phase 1 carry list).
- No automatic `confirmed` — the state machine and iron rules are unchanged; `confirmed` remains human-gated through the store API.
- No new language grammar work in tree-sitter itself; non-C support goes through the external extractor protocol only.
- No web service — the dossier is a static artifact, not a server.

## Anti-goals (failure even if it works)

- Citations that are not verbatim/digest-matched reaching a human reviewer (hallucinated citations are the phase's biggest risk).
- A budget blowup: an unattended run that mines thousands of items with no checkpoint or cost accounting.
- Portability "proof" that only re-runs the C path (that would test scale, not transferability).

## Constraints

- Iron rules (spec §6/§8): mined items enter `under_review` only; skills/scripts never write `specs/` outside the store API; `confirmed` requires all-sources-verified citations; unknowns never silently filtered.
- Digest backfill guardrail (`upsert-candidates.ts --facts`) stays mandatory in automated runs — unmatched empty digests fail loudly.
- Fact schema today: `kind ∈ {function, macro, include, block, annotation}` (`packages/core/src/models/facts.ts:12`). Workstream (c) will need kind generalization — this is an explicit core change with tests.
- `acp_delegate` is broken in this working directory; all execution is native main-session (owner decision, m00910).
- Repo docs/comments in American English; chat with owner in Traditional Chinese.

## Approaches considered

1. **Three parallel workstreams** (orchestrator, portability, visualization simultaneously) — rejected: visualization would stare at only two old targets, and the orchestrator would be designed against two samples; parallel agent sessions also multiply budget risk.
2. **Visualization first** — rejected: same input problem, plus it doesn't reduce the manual mining bottleneck that gates everything else.
3. **Chosen: 3a then 3b, with 3a merging orchestrator + portability proof** — the orchestrator IS the cheapest way to run a portability target, and each portability target exercises the orchestrator at a different difficulty. 3b consumes the resulting larger corpus.

## Workstream 3a — orchestrated run + portability proof

### 3a-1 Orchestrator (`wg_reverse_run`)

Form: a pi skill (`extensions/wagui/skills/wg-reverse-run/SKILL.md`) driving deterministic scripts for everything mechanical, with the agent doing only semantic work (reading sources, writing spec bodies). Steps:

1. `scanRepo` (existing) → facts file.
2. Coverage plan: `computeCoverage` against existing store → mining backlog (uncited fn+macro facts), chunked into batches of ≤ ~40 items (output-limit lesson).
3. Per batch: agent reads cited ranges, writes batch JSON (spec nodes, `under_review`, empty digests), `upsert-candidates.ts --facts` (digest backfill + loud fail).
4. Gate: `verifyStoreSpecs` must reach rate 1.0 before the batch is presented; failing items are re-mined or moved to an `unknown`-tracking list (never silently dropped).
5. Auto pre-screen report (reuse the Phase 2 generator pattern) → human decides per batch ("confirm all" / edit / reject).
6. Close-out: fidelity sample + event audit + drift check + session log + commit (Phase 2 pattern, scripted where possible).

Budget ledger: `.wagui/checkpoints/<run>/` recording batches completed, items mined/verified/decided, files read, and wall time — making an interrupted run resumable and a runaway run visible. (Token-level accounting is out of scope; batch/item counts are the budget unit.)

### 3a-2 Target (a): third C project — scale + preprocessor stress

**My call: GNU curl `lib/` subset.** Rationale: real-world, modular, heavily preprocessor-laden (the known tree-sitter-c weak point), and larger than sed's core subset — it tests scale without betting the phase on a 250k-line amalgamation. Scope is decided by coverage at run time: mine until ≥ 200 fn+macro facts are cited, prioritizing high-fact files (url.c, escape.c, getinfo.c, transfer.c, multi.c candidates). Fallback if network clone fails: distro source tarball (same path sed used). Expected friction to fix during the run: adjacent-macro overlapping ranges, attribute-macro split declarations (the `vbad_prog` pattern), ERROR-region recovery.

### 3a-3 Target (c): non-C language via external extractor — protocol proof

**My call: Python, stdlib-`ast`-based extractor.** Rationale: the protocol is language-agnostic by design (`ExtractorManifest {name, languages, command, args}` → stdin `{repoRoot, files}` → stdout facts JSON), but never tested with a real extractor. A Python extractor needs no tree-sitter and no native builds — it proves the protocol carries any parser. Target project: a small pure-Python library (~2–5k lines; candidate: `tabulate`, swappable by owner).

Required core change (small, TDD): generalize fact kinds for non-C languages — extend `kind` enum (e.g. `class`, `import`) or add a `language` field with kind mapping; `computeCoverage`/`checkDrift`/`verifyStoreSpecs` must treat the new kinds correctly (denominator = definition-like kinds). Spec-node `type` mapping stays within the existing enum (Python function/class → `impl-note`, import → dependency `impl-note`).

### 3a exit criteria

- Orchestrated run completes end-to-end on BOTH targets with: citations rate 1.0, drift clean at close, interrupted-rerun test passing (no state loss), human effort confined to batch decisions.
- Budget ledger shows per-run accounting for both runs.
- Protocol proof: the Python extractor is a real (non-toy) manifest exercised through `extractors/` + MCP `wg_scan` path, with its own verify-log.

## Workstream 3b — delivery layer

### 3b-1 Dossier generator

`wg_export_dossier` (MCP tool + CLI script): from a store root, emit two artifacts into `spike/runs/dossier/<target>/`:

1. **Static self-contained HTML** — spec graph (nodes/edges rendered from store data; `store.rebuildIndex()` already exports `specs/_graph/graph.json` with node ids, types, statuses and edges, so the generator consumes that export) + per-item cards (status, nature, citations with line ranges, edges) + a question index ("where is X implemented", "what constrains Y", "what breaks if Z changes" — answered by link navigation, not generated prose).
2. **Markdown dossier** — LLM-consumable: one index file + per-module files, same citation format, designed to be dropped into a future agent's context for transformation work.

### 3b-2 Packaging

pi gallery packaging for the extension (conventions confirmed at plan time), so the toolchain + a sample dossier are distributable.

### 3b exit criteria

- A dossier can be generated for sed, cJSON, and the 3a targets from committed data alone.
- Blind test: an LLM given ONLY the markdown dossier (no repo) answers ≥ 8/10 structural questions about a target (e.g. sed's program lifecycle, cJSON's ownership rules); a human can navigate the HTML to find any confirmed item's citations.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Hallucinated citations in automated mining | `--facts` digest backfill (loud fail) + rate-1.0 gate before human presentation; failing items quarantined to unknown list |
| Budget blowup on large targets | Batch cap ≤ 40 items, checkpoint ledger, coverage-driven scope (stop at ≥ 200 facts for target (a)) |
| tree-sitter-c preprocessor gaps at scale | Known carry items are the test; gaps become extractor fixes with regression facts, not silent skips |
| Protocol generalization breaks C path | Kind extension is additive + TDD; C stores re-verified (drift + coverage) after the core change |
| Dossier rot (stale vs store) | Dossier is generated on demand from the store; regeneration command documented in verify-log |

## Sequencing and rough size

3a-1 orchestrator scripts/skill (~1–2 sessions incl. tests) → 3a-2 curl run (~1–2 sessions, mostly agent mining) → 3a-3 Python extractor + kind generalization + run (~1–2 sessions) → 3b (~1–2 sessions). Total ≈ 4–7 sessions. Each sub-workstream ends with its own commit + verify-log entry; the phase ends with `spike/REPORT-phase3.md`.

## Left to the builder (plan stage)

- Exact curl file list (coverage-driven at run time) and batch boundaries.
- Fact-kind generalization shape (enum extension vs language field) — decided in the plan with tests.
- Dossier HTML rendering approach (hand-rolled SVG/canvas vs static markup) — owner may care about the look; offer mockups at plan time.
- Gallery packaging specifics (pi conventions).
