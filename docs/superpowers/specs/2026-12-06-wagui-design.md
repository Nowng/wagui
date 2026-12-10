# wagui — Design Document

Date: 2026-12-06
Status: builder check done (sub-agent environment was broken; the main-session agent performed it); includes owner decisions D8 (host-model only), D9 (sed/cJSON dual targets), D10 (pi package distribution), D11 (v1 language scope); pending owner approval
Author: pi agent session (brainstormed with the owner)
Language rule (owner, 2026-12-06): all generated docs and code comments are written in American English, kept concise and unambiguous so small LLMs (4B–9B) can parse them correctly.

## 1. Intent and Why

The owner's goal: let AI/LLMs and humans cooperate through the full lifecycle of "legacy system recovery and re-implementation" — reverse-engineer a trustworthy software specification from an old codebase (code only, plus maybe a few docs), refine it through human-in-the-loop review, derive design/implementation/test specs, and finally have the AI re-implement new software.

Existing tools (Spectra, Spec Driver, OpenSpec, codetospec, aws reverse-spec-flow, DDS, Reversa) each cover a fragment, but none combines all three of:

- Mechanically verifiable specification trust (citation traceability + independent verification + three-state classification)
- A human-in-the-loop workflow centered on the **lifecycle of spec items**
- Two-way traceability across the whole process (code ↔ requirements ↔ design ↔ tests ↔ new code)

wagui stitches these three together into one platform. Runtime environment: **the pi agent** (delivered as a pi package with MCP tools + skills). The LLM backend is not fixed (open or closed source, through pi's provider layer).

## 2. Goals / Non-goals / Anti-goals

### Goals

- **G1 Reverse recovery**: produce structured spec items from an old codebase (+ optional docs), each carrying a source fingerprint (file:lines + code digest). **v1 languages (owner decision D11): C/C++, TypeScript/JavaScript, Python, Go, Java.** Later: Rust, Perl, Bash, then PHP, Ruby.
- **G2 Three-state classification**: recovery results are automatically classified as `confirmed` (hard evidence, e.g. extracted directly from the AST), `under_review` (LLM inference, needs human confirmation), `unknown` (insufficient evidence or undeterminable behavior). The goal is **honest status**, not 100% recovery.
- **G3 Human-in-the-loop review and authoring**: humans review, confirm, extend, and trim specs in natural language inside a pi session; the LLM converts the semantics into structured changes (with citations and lifecycle events).
- **G4 Spec derivation**: generate design, implementation, and test specs from requirement specs; automate what can be automated, and explicitly mark the rest as "needs human / needs extra tooling".
- **G5 Iterative implementation**: the AI reads all specs and implements in phases, calling external tools (linter, formal checker, coverage, test runner) until convergence.
- **G6 Traceability loop**: any spec item is traceable both directions: supporting code lines → requirement → design decision → test case → location in the new code.

### Non-goals

- No 100% automatic recovery (human confirmation is part of the process, not an obstacle).
- No Web UI / multi-user platform (initially single-user + pi session; team sharing goes through git).
- No binding to a specific LLM vendor.
- Not a general requirements-management product (only serves the recovery-and-rebuild scenario).

### Anti-goals (building these counts as failure)

- **Prompt-only guarantees**: trust must be decided by deterministic code (citation resolution, state machine, coverage counting), never by agent self-reporting.
- **One-way pipelines**: artifacts must be reachable in both directions (from new code back to requirements; from requirements to old-code evidence).
- **Silently dropping uncertain specs**: `unknown` is a first-class citizen — always queryable and counted.
- **Big-bang rewrite**: process 5 must support incremental, interruptible, resumable iteration.

## 3. Constraints

- **Runtime environment**: the pi agent. **Distribution (owner decision D10): wagui ships as a pi package** — installable via `pi install npm:… / git:… / <path>`, with `extensions/`, `skills/`, `prompts/` discovered by convention (see https://docs.pi.dev/latest/packages). Deliverables = MCP server (tools) + pi skills (workflow playbooks) + CLI (batch/CI use). The package install must set up all external toolchains: npm dependencies (including native tree-sitter grammar builds) **and a Python venv** with the Python packages the tool adapters need (`scripts/setup.sh`).
- **Language/runtime**: TypeScript 5.x + Node.js 20+ (owner confirmed approach A).
- **LLM call mode (owner decision D8)**: **host-model only**. The core contains no LLM client and manages no API keys; all inference (candidate rule extraction, semantic conversion, derivation) is driven by the host model in the pi session via skills. Large batch recovery uses per-module sub-context isolation (DDS-style context isolation); parallelize with the host's sub-agent mechanism where useful. The core only handles state, checkpoints, budget accounting, and verification.
- **v1 language scope (owner decision D11)**: C/C++, TypeScript/JavaScript, Python, Go, Java. tree-sitter grammars for these are part of the shipped toolchain.
- **License**: the plan is to borrow designs and code from Spectra (MIT), codetospec (MIT), and aws reverse-spec-flow (MIT-0); all are compatible — keep copyright notices.
- **Cost**: reverse engineering and derivation are token-heavy; budget control (dry-run preview, budget caps, checkpoint resume) is a first-class need from day one. Under host-model-only mode, cost control means: module-granularity resume, graph-only fast path, `wg_budget` usage stats.
- **Storage**: git-friendly files are the source of truth (Markdown + YAML frontmatter); SQLite is only a rebuildable derived index.
- **Offline operation**: the deterministic core (fact extraction, citation verification, state machine, coverage) never depends on an LLM.

## 4. Approaches (brainstorm record)

| Approach | Content | Trade-off | Verdict |
|------|------|-----------|------|
| **A** | TS monorepo: core function library + single MCP server + pi skills | Smoothest ecosystem fit, reuses Spectra assets; medium performance | ✅ **Owner selected** |
| B | Go core + TS MCP bridge | Faster batches, forkable codetospec; but Spectra assets unusable, extra bridge layer | Rejected |
| C | Skills-first pure Markdown | Fast to ship; but guarantees rely on prompt discipline, contradicting machine-decidable three-state goals | Rejected (usable as a Phase 0 prototype reference) |

## 5. Overall Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Layer 3 — pi skills (workflow playbooks, human in loop)      │
│  wg-reverse    wg-spec(review+author)   wg-derive  wg-implement │
└──────────────┬──────────────────────────────────────────────┘
               │ MCP tools
┌──────────────▼──────────────────────────────────────────────┐
│  Layer 2 — MCP server (thin shell: arg validation + session    │
│           state, no business logic)                             │
└──────────────┬──────────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────────────────────────┐
│  Layer 1 — core library (deterministic, testable, CLI-runnable) │
│  facts/    tree-sitter extraction (symbols/routes/tables/       │
│            refs/imports) + external extractor protocol          │
│            (codetospec facts v1 style)                          │
│  store/    spec store: files as truth + SQLite derived index,   │
│            lifecycle state machine, citation resolution,        │
│            event log                                            │
│  graph/    traceability graph (typed edges), coverage           │
│            denominator, impact analysis                         │
│  verify/   citation verification, fidelity spot-checks,         │
│            drift, coverage gates                                │
│  pipeline/ reverse pipeline orchestration                       │
│            (budget/checkpoint/incremental)                      │
│  models/   Zod schemas: SpecNode / FactNode / Edge / Event      │
└──────────────────────────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────────────────────────┐
│  External tool adapter layer (Phase 3+): test generator,        │
│  linter, coverage, formal checker, build/test runner —          │
│  attached as CLI subprocesses or MCP proxies                    │
└──────────────────────────────────────────────────────────────┘
```

Layering principle: **all LLM intelligence lives in Layer 3 (skills + host model)**; Layer 1/2 are deterministic tools. Skills read code and write spec semantics; the core verifies, accounts, and traces. Any structured data produced by an LLM must pass the core's mechanical validation before it enters the store (schema validation, citation resolution, ID existence).

## 6. Data Model (core)

### 6.1 SpecNode (spec item — the store's first-class citizen)

```yaml
# specs/rules/billing.prorata.md (human-readable truth source; YAML frontmatter is the machine interface)
id: rule.billing.prorata-activation        # globally unique, stable, immutable
type: requirement                          # requirement | design-decision |
                                           # impl-note | test-case | constraint
ears: event                                # requirement shape (ubiquitous|event|state|...)
status: under_review                       # see 6.3 state machine
nature: business                           # business | presentation | technical
origin: inferred                           # explicit(docs/code comments) | inferred(LLM/AST)
confidence: 0.72
sources:                                   # evidence; multiple allowed
  - path: src/billing/prorata.c
    lines: 42-118
    digest: sha256:...                     # digest of the evidence code (drift detection)
    certainty: static                      # static | proved (runtime-verified)
edges:
  - { type: satisfies, to: req.auth.session-timeout }
  - { type: tested_by, to: test.billing.prorata-01 }
review:                                    # review log (append-only)
  - { at: 2026-12-06, by: human, action: confirm, note: "matches 2019 billing rules" }
```

### 6.2 FactNode (mechanically extracted fact — separate from SpecNode)

Symbols, routes, tables, imports, etc. are produced by parsers/extractors; the LLM only consumes them, never produces them. Runtime facts with `certainty: proved` outrank static inference.

### 6.3 Lifecycle state machine (SpecNode.status)

```
                 ┌──────────(human confirms)─────────┐
generated ──► under_review ──────────────► confirmed ──► superseded
     │              │                        ▲                │
     │              └──(human rejects/edits)──► generated     │(replaced by newer spec)
     └──(insufficient evidence, direct)──► unknown ◄──(verification failed / behavior untestable)──┘
                                   unknown ──(human adds evidence)──► under_review
```

Rules (enforced by the core, not by skill self-discipline):
- `confirmed` requires ALL sources to pass citation verification
- `superseded`/`deleted` must record an edge to the successor plus a review event (so "why was this deleted" stays traceable)
- `unknown` can never be silently filtered; all statistics reports must list the unknown count separately

### 6.4 Storage layout

```
<project>/
├── specs/                      # git-managed, source of truth
│   ├── requirements/  design/  impl/  tests/     # one directory per type
│   ├── _graph/graph.json       # derived export (readable by humans/AI)
│   ├── _meta/index.db          # SQLite derived index, deletable and rebuildable
│   └── _meta/events.jsonl      # append-only event log (reviews, status changes)
├── facts/                      # reverse-phase artifacts (regenerable, may be gitignored)
└── .wagui/                     # pipeline state: checkpoints, budget ledger, run logs
```

## 7. MCP Tool List (Layer 2, ~18 tools)

Naming prefix `wg_`. Principle: read tools are idempotent and side-effect free; write tools must carry evidence/reason parameters.

**Store (read)**
1. `wg_store_open` — open/initialize the spec store (with migrations)
2. `wg_spec_get` — fetch items by id/keyword/type
3. `wg_spec_query` — structured query (status, nature, missing evidence, unknown lists)
4. `wg_spec_search` — FTS full-text + semantic search (graph_query-style BFS)

**Store (write — all validated by the core)**
5. `wg_spec_upsert` — create/modify items (must carry sources or a review event)
6. `wg_spec_transition` — status transition (state-machine validated)
7. `wg_spec_link` — add/remove typed edges
8. `wg_spec_note` — append a review event (record of human decisions)

**Reverse**
9. `wg_scan` — facts extraction (tree-sitter + extractors); produces the coverage denominator
10. `wg_reverse_run` — pipeline orchestration: budget, checkpoint, incremental; the LLM-inference part is driven skill-side, this tool manages state
11. `wg_reverse_report` — three-state statistics, coverage, failure lists

**Verification/consistency**
12. `wg_verify_citations` — full or sampled citation verification (fidelity spot-checks)
13. `wg_check_drift` — evidence-code change detection (digest comparison), CI-usable (exit code)
14. `wg_coverage` — denominator coverage report (how many code-graph nodes lack a spec)

**Export/derivation**
15. `wg_derive_matrix` — traceability matrix (requirement↔design↔test gaps)
16. `wg_export` — graph.json / Markdown summaries / Mermaid
17. `wg_budget` — budget query and accounting
18. `wg_tool_run` — external tool adapters (whitelisted CLIs: test/lint/coverage; Phase 3+)

## 8. pi skills (Layer 3, four)

| Skill | Process | Responsibility playbook (summary) |
|-------|---------|-----------------|
| `wg-reverse` | Process 1 | Batch: scan → build denominator → mine per module (isolated context per module) → emit cited candidate items → automatic three-state classification → report the review queue. Human touchpoints: scope confirmation and spot-checks only |
| `wg-spec` | Processes 2+3 (merged) | Interactive: read the review queue → present items individually or in groups (with evidence summaries) → convert the human's semantic decisions into upsert/transition/note calls; also supports greenfield authoring from scratch (same tools, different entry playbook) |
| `wg-derive` | Process 4 | Generate design/impl/test specs from confirmed requirements; call `wg_tool_run` for test skeletons; write `unknown` + "needs human / needs tooling" markers where derivation fails; emit a traceability-matrix gap report |
| `wg-implement` | Process 5 | Read all confirmed specs → implement in phases (each phase passes lint/test/coverage gates) → write spec problems back on failure (spec contradictions open under_review items; never silently work around) → incremental and resumable |

Iron rule for the skills/MCP split: **skills never write spec files directly** — all spec changes go through MCP write tools (guaranteeing validation cannot be bypassed); skills only orchestrate, present, and converse with humans.

## 9. Key Decision Records (reviewable by the builder)

| # | Decision | Rationale |
|---|------|------|
| D1 | TypeScript monorepo (approach A) | Owner confirmed; smoothest ecosystem fit with pi/MCP SDK |
| D2 | First vertical slice = C (C++ follows) | Highest priority in the owner's language list; mature tree-sitter-c/cpp; the most painful legacy-recovery scenario |
| D3 | Processes 2 and 3 merged into one `wg-spec` skill | Same tools, same state machine; only the entry playbook differs |
| D4 | Files (MD+frontmatter) as truth source, SQLite as rebuildable index | Git-friendly, diffable, reviewable; index corruption loses nothing |
| D5 | All LLM intelligence in the skill layer; the core is purely deterministic | Satisfies the anti-goal "prompt-only guarantees" |
| D6 | Borrow: codetospec's facts v1 protocol and EARS node model, Spectra's tree-sitter pipeline and budget mechanism, reverse-spec-flow's coverage denominator and UNKNOWN discipline, DDS's fidelity spot-checks | Take the best of each; MIT-family licenses are compatible |
| D7 | Test framework Vitest; CI must run `wg_check_drift` and `wg_verify_citations` self-check tests | Consistent with the Spectra ecosystem |
| D8 | **Host-model only**: no LLM client in the core; all inference runs on the pi session host model (owner, 2026-12-06) | Purest architecture, zero key management; batch efficiency mitigated by sub-context isolation + checkpoints (see risk table) |
| D9 | Development/test dual targets: **GNU sed core subset** (main E2E) + **cJSON** (CI smoke). E2E automation = characterization-test corpus + the official GNU sed testsuite as the behavior-equivalence oracle for the new implementation | Deterministic behavior lets codebase↔spec↔new-code be verified mechanically end to end; the official testsuite provides the equivalence criterion for free |
| D10 | **Distribution as a pi package** (owner, 2026-12-06): `extensions/` + `skills/` + `prompts/` discovered by convention or via the `pi` manifest; runtime deps in `dependencies`; `pi-package` keyword; setup scripts install npm deps and a Python venv | Matches pi's documented packaging model; one-command install (`pi install …`); bundles the SE toolchain with the agent |
| D11 | **v1 languages: C/C++, TypeScript/JavaScript, Python, Go, Java** (owner, 2026-12-06); Rust/Perl/Bash/PHP/Ruby deferred to later phases | Owner scope decision; keeps Phase 5 focused on the remaining languages |

## 10. Development Plan (five phases, each with an exit criterion)

### Phase 0 — Spike validation (~1 week)
- Targets: **GNU sed core subset** (primary) and **cJSON** (smoke). Hypothesis: tree-sitter-c facts extraction → (host model driven via skill) EARS candidates → citation verification pass rate
- Also measure: token consumption and wall-clock time for one-module mining, to calibrate the Phase 1 budget model (Spectra `--mode graph-only` is a facts-quality reference only, not a dependency)
- v1 readiness work is planned alongside the spike: multi-language grammar preparation (Task 9), toolchain setup scripts for npm + Python venv (Task 10), pi package skeleton (Task 11)
- **Exit criterion**: citation verification pass rate ≥ 90%, or failure modes are clearly identified with recorded mitigations; if below, revisit the model before proceeding (this is the go/no-go point)

### Phase 1 — MVP: reverse + three-state store (~4–6 weeks)
- Core: models (Zod), store (files + SQLite + event log), facts (tree-sitter for all v1 languages + 1 example extractor), verify (citation resolution, digest)
- MCP: 8 store read/write tools + wg_scan + wg_reverse_report + wg_verify_citations
- Skill: `wg-reverse` (single-module granularity, human-supervised)
- **Exit criterion**: ≥ 200 three-state-classified items produced for the GNU sed core subset, all citations mechanically verifiable, unknown counts correct; interrupted reruns lose no state; the whole cJSON project completes within a single session

### Phase 2 — Collaborative review + coverage/drift gates (~3–4 weeks)
- `wg-spec` skill (review-queue browsing, grouped confirmation, add/edit/delete, greenfield entry)
- Core: coverage denominator, `wg_coverage`, `wg_check_drift`, fidelity spot-checks (fidelity-judge mode)
- **Exit criterion**: one real review session processes 50 under_review items with a complete event log; drift alerts fire correctly for changed code

### Phase 3 — Spec derivation (~4 weeks)
- `wg-derive` skill + `wg_derive_matrix` + `wg_tool_run` whitelist
- Test-skeleton generation (unit-test stubs, test-pattern library), external tool integration (first: one language's test runner + coverage)
- **Exit criterion**: for the requirement package finalized in Phase 2, produce design/impl/test spec sets with traceability-matrix gaps < 10% and every gap explicitly marked

### Phase 4 — Implementation loop (~6–8 weeks)
- `wg-implement` skill: phased implementation + gated iteration + spec-problem write-back
- Behavior-equivalence infrastructure: characterization-test recording/replay framework (for runnable legacy systems)
- Formal checker integration (optional later; the Specula route for core business logic)
- **Exit criterion**: complete the end-to-end run "GNU sed subset → specs → new implementation"; **the new implementation passes the official GNU sed testsuite at a registered baseline rate** (the mechanical behavior-equivalence criterion), with an old-vs-new behavior comparison report; the same pipeline reruns fully automatically on cJSON (CI)

### Phase 5 — More languages + scale (ongoing)
- Add grammar + extractor + .scm in order: Rust → Perl → Bash → PHP → Ruby (v1 languages C/C++, TS/JS, Python, Go, Java are already prepared in Phase 0 Task 9 and Phase 1)
- Golden-master tests (per-language AST extraction accuracy ≥ 90%), large-repo performance, parallel mining
- **Exit criterion**: every language passes golden-master; a mixed-language project of ≥ 100K LOC runs process 1 end to end

## 11. Left to the builder

- Internal module boundaries and naming in the core (this doc only fixes contracts)
- SQLite schema details, FTS5 usage
- MCP server process model (stdio single instance vs per-project instance)
- Concrete test organization, CI configuration
- Field-level tweaks to the extractor protocol (baseline: codetospec facts v1)

## 12. Risk Register

| Risk | Mitigation |
|------|------|
| C/C++ macros and conditional compilation break citations | Phase 0 spike validates this first; widen citation granularity to blocks; anything uncertain becomes under_review |
| LLM hallucinates business rules | Mandatory citations + fidelity spot-checks + adversarial review (borrow the codetospec crosscheck design) |
| Token cost runs away on large repos | Budget gates + incremental checkpoints + graph-only fast path |
| Three-state discipline abused (mark everything confirmed for speed) | Hard state-machine constraint: confirmed requires all evidence to pass verification, else the write is rejected |
| Legacy system cannot run (characterization tests impossible) | Unknown discipline + static-evidence downgrade path, explicitly labeled "behavior unverified"; the dev targets (sed/cJSON) run, so this does not apply to them |
| Host-model-only makes large batch recovery slow and context-hungry | Module-granularity sub-context isolation + checkpoint resume + graph-only fast path + wg_budget usage stats; Phase 1 validates host sub-agent parallel mining feasibility |
| Native tree-sitter builds fail on user machines (D10 packaging risk) | setup.sh verifies each grammar loads; documented fallback to tree-sitter WASM (`tree-sitter-wasms`); verify-env.sh fails loudly per check |