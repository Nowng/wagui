# wagui 3b — Delivery Layer: Dossier Generator + pi Package Packaging

Date: 2026-12-07 · Branch: `main` · Spec: `docs/superpowers/specs/2026-12-06-wagui-phase3-design.md` § Workstream 3b

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans (native execution in this session; `acp_delegate` has a recorded broken-environment constraint in this working directory — do not dispatch) or superpowers:subagent-driven-development if the owner enables sub-agents. Steps use checkbox (`- [ ]`) syntax.

**Goal:** From a spec store's committed data alone, generate a self-contained HTML dossier (graph + item cards + question index) and an LLM-consumable markdown dossier, exposed via `wg_export_dossier` (MCP tool + CLI), for all four stores (sed, cJSON, curl, tabulate); then make the whole toolchain distributable as a pi package with a sample dossier, verified by a blind-test exit criterion.

**Architecture:** New `packages/core/src/export/dossier.ts` module consumes the store exactly like `verify-store`/`close-run` do (`SpecStore.open(root)` + direct reads of `specs/**/*.md` frontmatter via `parseSpecNode`). Two pure renderers (`renderMarkdownDossier`, `renderHtmlDossier`) take a serializable `DossierData` and emit strings/files — no I/O inside renderers, so tests are deterministic. A thin CLI (`spike/scripts/export-dossier.ts`) and one MCP tool (`wg_export_dossier`) wrap the loader + renderers. Output: `spike/runs/dossier/<target>/{index.html, dossier/index.md, dossier/modules/*.md}`.

**Tech stack:** TypeScript 5 + Node 20+ ESM, vitest, zod (existing models), zero new runtime dependencies. HTML is one self-contained file: inline SVG graph (layout computed at generation time, deterministic) + embedded JSON + ~100 lines of vanilla JS for filter/search (progressive enhancement: everything readable without JS).

**Spec coverage:** design §3b-1 (both artifacts, question index by navigation not prose), §3b-2 (pi package), §3b exit criteria (committed-data-only, blind test ≥ 8/10, human HTML navigation), risk "dossier rot" (generated on demand, regeneration command documented).

## Global constraints

- Language rule (owner, design doc): generated docs and code comments in American English, concise.
- TDD: for every core task — write the failing test, run it, see it fail, implement, run to green, commit.
- **Store roots are store ROOTS** (they contain `specs/`): `spike/runs/phase1/sed`, `spike/runs/phase1/cjson`, `spike/runs/phase3/curl`, `spike/runs/phase3/tabulate`. Never append `/specs` (carry item 5 — the doubled-root incident).
- Dossier generation is READ-ONLY against stores; never writes to `<store>/`.
- Never fabricate spec content: renderers may only serialize what `DossierData` carries from store files. No invented prose in the question index — links and filters only.
- Deterministic output: no timestamps inside rendered content except an explicit `generatedAt` field, and CLI accepts `--generated-at <ISO>` to make byte-identical regeneration possible.
- Commits: conventional format, one task = one commit minimum.

## Review focus (top failure modes — every task's tests should make one of these impossible)

1. **Committed-data leakage** — dossier reads facts/, .wagui/, or anything outside `specs/`; Task 6's clean-export diff catches it.
2. **Non-self-contained HTML** — any external URL (CDN, fonts) or build step; Task 3 asserts no `src=`/`href=` external references and the file works from `file://`.
3. **Citation fidelity** — a rendered citation differs from store frontmatter (path/lines/digest); Task 2's round-trip digest-subset assertion.
4. **storeRoot confusion** — doubled `/specs` or repo-root mixups; every entry point validates `existsSync(join(root,"specs"))` and fails loudly (Task 1, Task 4, Task 5).
5. **Blind test not actually blind** — answering agent can see the repo; Task 7 runs the agent with cwd outside the repo and records the environment in the evidence file.

---

### Task 1: Dossier data loader (core)

**Files:**
- Create: `packages/core/src/export/dossier.ts`
- Create: `packages/core/src/export/__tests__/dossier.test.ts`
- Modify: `packages/core/src/index.ts` (export new module)

**Interfaces:**
- Consumes: `SpecStore.open(root)` from `packages/core/src/store/store.ts:81` (or its entry-loading internals — prefer reusing the store's own md+frontmatter parsing; if entry iteration is not public, parse `specs/**/*.md` directly with the existing frontmatter parser and `parseSpecNode` from `packages/core/src/models/index.ts`), `graph.json` shape `{ generatedAt, nodes: [{id, type, status, edges}] }` written by `rebuildIndex()` (`store.ts:348`).
- Produces (exact names other tasks depend on):
  ```ts
  export interface DossierItem {
    id: string; type: SpecType; ears: Ears | null; status: Status;
    nature: Nature; origin: Origin; confidence: number; title: string;
    sources: Source[]; edges: Edge[]; body: string; relPath: string;
  }
  export interface DossierData {
    storeRoot: string; target: string; generatedAt: string;
    items: DossierItem[]; counts: { total: number; byStatus: Record<Status, number>; byType: Record<SpecType, number> };
  }
  export function loadDossierData(storeRoot: string): DossierData
  export function renderMarkdownDossier(data: DossierData, outDir: string): { index: string; modules: string[] }
  export function renderHtmlDossier(data: DossierData): string
  ```
  (Task 1 implements only `loadDossierData` + types; renderers land in Tasks 2–3 with their signatures already declared here.)
- `target` = basename of the resolved storeRoot. Throws `invalid store root: <path> (expected a directory containing specs/)` when `join(storeRoot,"specs")` is missing.

**Steps:**
- [x] Write failing test: build a tmp fixture store (one `requirements/*.md` + one `impl/*.md` via `parseSpecNode` round-trip or hand-written frontmatter incl. `edges` and multi-source `sources`), then: `loadDossierData` returns correct counts/items/bodies; missing-`specs/` root throws the exact message above; `_meta/` and `_graph/` are excluded from items.
- [x] Run `npx vitest run packages/core/src/export` — confirm FAIL (module missing).
- [x] Implement `dossier.ts`; export from `packages/core/src/index.ts`.
- [x] Run test — PASS. Run full `npm test` — green.
- [x] Commit: `feat(core): dossier data loader (loadDossierData) for 3b export`.

### Task 2: Markdown dossier renderer

**Files:**
- Create: `packages/core/src/export/__tests__/markdown-dossier.test.ts`
- Modify: `packages/core/src/export/dossier.ts` (implement `renderMarkdownDossier`)

**Interfaces:**
- Consumes: `DossierData` (Task 1), `writeFileSync`/`mkdirSync`.
- Produces: writes `<outDir>/index.md` + `<outDir>/modules/<slug>.md`; returns `{ index, modules }` absolute paths. Module grouping: primary (first) source's `dirname(source.path)`, slugified (`.`/`/` → `-`, `..` → `root`); no-source items → `uncited` module. Index.md: title, store root, generatedAt, counts table, then one row per item: `[id](modules/<slug>.md#<id>) — title (status/type)`. Module files: per item, heading `### <id>`, frontmatter-style facts block (type/ears/status/nature/origin/confidence), body, **citations exactly as in frontmatter** (`path:startLine-endLine` + full `sha256:` digest), and an edges list with link anchors.

**Steps:**
- [x] Write failing test: fixture with 2 modules' worth of items; assert index links resolve to real files, every `sha256:` digest appearing in output is a subset of fixture digests (**citation-fidelity round trip**), uncited grouping works.
- [x] Run — FAIL. Implement. Run — PASS. Full suite green.
- [x] Commit: `feat(core): markdown dossier renderer (index + per-module files)`.

### Task 3: HTML dossier renderer

**Files:**
- Create: `packages/core/src/export/__tests__/html-dossier.test.ts`
- Modify: `packages/core/src/export/dossier.ts` (implement `renderHtmlDossier`)

**Interfaces:**
- Consumes: `DossierData` incl. inline graph read? **No** — `renderHtmlDossier(data)` takes only `DossierData`; the CLI (Task 4) reads `specs/_graph/graph.json` separately and passes it via an optional `graph?: { generatedAt: string; nodes: {id,type,status,edges}[] }` field added to `DossierData` (loader does NOT read it, keeping Task 1 pure; CLI fills it).
- Produces: one self-contained HTML string:
  - Header: target, generatedAt, counts (status/type).
  - Graph: inline SVG, deterministic radial layout computed in TS at generation time — nodes grouped by type in rings, colored by status (confirmed=green, under_review=amber, others=gray), edges as lines; node `<title>` tooltips carry id.
  - Item list: filterable by status/type + free-text search (vanilla JS over embedded JSON); each item is a card anchor `#<id>` with title, status, nature, citations (path:lines + digest), edges (links to `#<to>`).
  - Question index section: three preset filters/links ("where is X implemented" → filter type=impl-note + search; "what constrains Y" → type=constraint; "what breaks if Z changes" → items whose edges include `tested_by`/`satisfies` inbound) — navigation only, no prose answers.
  - Embedded `<script type="application/json">` payload; NO external resources, NO build step.

**Steps:**
- [x] Write failing test: render fixture data; assert (a) no `src="http` / `href="http` / external font or CDN references, (b) every item id appears as an anchor, (c) every digest appears, (d) output is byte-identical across two calls with same input (determinism), (e) embedded JSON parses.
- [x] Run — FAIL. Implement. Run — PASS. Full suite green.
- [x] Commit: `feat(core): self-contained HTML dossier renderer (inline SVG graph, filters, question index)`.

### Task 4: CLI `export-dossier`

**Files:**
- Create: `spike/scripts/export-dossier.ts`

**Interfaces:**
- Consumes: `loadDossierData`, graph.json direct read, both renderers (Tasks 1–3); CLI pattern per `spike/scripts/checkpoint.ts` (positional args + `--flag value`, exit 2 on bad args).
- Produces: `npx tsx spike/scripts/export-dossier.ts <storeRoot> [--out <dir>] [--format md|html|both] [--generated-at <ISO>]`
  - Default `--out` = `spike/runs/dossier/<target>` (target = basename(storeRoot)); default `--format both` → writes `<out>/index.html` + `<out>/dossier/index.md` + `<out>/dossier/modules/*.md`.
  - Prints a summary line: item count, output paths, counts by status. Exit 0; exit 2 on invalid store root (loud message per Task 1 contract).
  - Writes `<out>/README.md` recording the exact regeneration command + store sha (`git rev-parse HEAD` of store's repo) — anti-dossier-rot mitigation required by design §Risks.

**Steps:**
- [x] Implement CLI (thin wrapper; no new logic in it beyond arg parsing + graph read + README).
- [x] Smoke-run against `spike/runs/phase3/tabulate` into a /tmp out dir; verify counts match `loadDossierData` output and store is unmodified (`git status` clean in spike/runs/phase3/tabulate).
- [x] Commit: `feat(scripts): export-dossier CLI (md + html from committed store data)`.

### Task 5: MCP tool `wg_export_dossier`

**Files:**
- Modify: `packages/mcp/src/server.ts` (new `server.registerTool` block, pattern per `wg_scan` at server.ts:221)
- Modify: `packages/mcp/src/__tests__/` (add tool test, pattern per existing tests)

**Interfaces:**
- Consumes: Task 4 logic — extract shared function into core (`exportDossier(storeRoot, opts)`) rather than importing scripts/ from the MCP package; CLI and MCP tool both call it.
- Produces: tool `wg_export_dossier` with input schema `{ storeRoot: string (min 1), outDir?: string, format?: "md"|"html"|"both", generatedAt?: string }`; returns text summary (items, byStatus, output paths). Missing `specs/` → tool error (isError), never a silent empty dossier.
- Update extension comment in `extensions/wagui/index.ts` (13 → 14 wg_ tools) and any tool-count assertions.

**Steps:**
- [x] Write failing MCP test: call tool against fixture store → files exist; against bogus root → isError.
- [x] Run — FAIL. Implement. Run — PASS. Full suite green (`npx vitest run packages/mcp` + core).
- [x] Commit: `feat(mcp): wg_export_dossier tool (14th wg_ tool)`.

### Task 6: Generate all four dossiers from committed data alone

**Files:**
- Create: `spike/runs/dossier/{sed,cjson,curl,tabulate}/` outputs (HTML + markdown; committed — they are deliverables, and the cJSON sample doubles as gallery demo)
- Create: `spike/runs/dossier/README.md` (per-target regeneration commands, inputs, counts)

**Interfaces:**
- Consumes: CLI (Task 4). Store roots: `spike/runs/phase1/sed`, `spike/runs/phase1/cjson`, `spike/runs/phase3/curl`, `spike/runs/phase3/tabulate`.

**Steps:**
- [x] Clean-export proof: `git archive HEAD | tar -x -C /tmp/dossier-clean` then run the CLI against the four stores in the extracted tree with `--out /tmp/dossier-clean-out/<target>`; diff against in-repo outputs ignoring the `generatedAt` line (`diff -r --exclude=index.html <(sed ...)`) — or simpler: run once inside the archive, copy results into `spike/runs/dossier/`, and assert `git status` shows no store-file modifications. This is the committed-data-only gate (review focus 1).
- [x] Verify counts against verify-logs: sed 203, cJSON 133, curl 373, tabulate 412 items; all status `confirmed` expected — any non-confirmed item must be investigated, never silently rendered differently.
- [x] Spot-check citations: pick 3 items per target, confirm `path:startLine-endLine` + digest match the store frontmatter exactly.
- [x] Commit: `feat(dossier): generated dossiers for sed, cJSON, curl, tabulate from committed data`.

### Task 7: Blind test + human navigation check

**Files:**
- Create: `spike/runs/dossier/blind-test.md` (questions, environment description, answers, score)

**Interfaces:**
- Consumes: tabulate (or sed) markdown dossier copied to a location outside the repo (`/tmp/blind/`).

**Steps:**
- [x] Write 10 structural questions spanning the dossier (e.g. for sed: program lifecycle, regex handling entry points, which constraints govern buffer growth; for tabulate: how alignment encoding reaches output, numparse behavior, style/format dispatch). Record questions BEFORE seeing answers.
- [x] Run the answering agent blind: prefer `acp_delegate` oracle ONLY if a 1-call probe shows the environment works now (constraint m00910 said broken; if broken, fallback: `pi -p` one-shot subprocess with cwd `/tmp/blind` and no project files, prompt = questions + dossier index/modules only). Copy dossier to `/tmp/blind/` so the agent cannot wander into the repo; record the exact command in blind-test.md (review focus 5).
- [x] Score: ≥ 8/10 pass; each answer must cite dossier file+anchor as evidence. Record per-question evidence. If < 8/10: fix dossier gaps (missing edges? unclear grouping?), regenerate, re-run — max 2 iterations, then report to owner.
- [x] Human navigation: owner (or reviewer sub-agent) opens `spike/runs/dossier/cjson/index.html` from `file://`, picks any 3 confirmed items, navigates card → citations; record checkmarks in blind-test.md.
- [x] Commit: `docs(dossier): blind-test evidence and navigation check`.

### Task 8: pi package packaging (3b-2)

**Files:**
- Modify: `package.json` (verify only — manifest already present: `pi.extensions`, `pi.skills`, `pi-package` keyword, `files[]`)
- Modify: `README.md` (install/usage section)
- Check: `scripts/setup.sh` (design D10: must install npm deps; the Python extractor is stdlib-only so NO venv is needed — verify setup.sh checks `python3` presence instead and says so)

**Interfaces:**
- Consumes: pi packaging conventions (design D10; phase0 plan §447: convention dirs or `pi` manifest; `pi-package` keyword → gallery eligibility; `pi install npm:<pkg> / git:<repo> / <path>`; runtime deps in `dependencies`).

**Steps:**
- [x] `npm pack --dry-run` — confirm tarball contains `extensions/wagui/index.ts`, `skills/*/SKILL.md`, `packages/*/dist` build outputs (run `npm run build` first; if MCP dist is gitignored/regenerated by setup, package.json `files` + postinstall must cover it — document whichever path chosen).
- [x] Verify `dependencies` (not devDependencies) carries everything a fresh `pi install <path>` needs to run `wg_*` tools; the tabulate extractor needs only system `python3`.
- [x] README: add "Dossier export" usage (CLI + MCP tool invocation examples, sample dossier path for cJSON).
- [x] Commit: `chore(packaging): 3b-2 pi package readiness (dossier docs, setup check)`.

### Task 9: REPORT-phase3.md §3b + phase close

**Files:**
- Modify: `spike/REPORT-phase3.md` (append/complete 3b section; flip status line)

**Steps:**
- [x] Record: exit-criteria table (committed-data-only proof, blind score, navigation check), corpus/dossier counts, packaging status, carry items resolved vs added.
- [x] Commit: `docs(spike): Phase 3 report — 3b complete (dossiers, blind test, packaging)`.
- [x] Full test suite + present final summary to owner; branch handling per owner preference (last time: local merge, none needed — already on main).

---

## Self-review notes (writer)

- Spec coverage: §3b-1 → Tasks 1–5; §3b-2 → Task 8; exit criteria → Tasks 6–7; dossier-rot risk → Task 4 README; question index "no prose" → Task 3 constraint.
- Type consistency: `DossierItem/DossierData/renderMarkdownDossier/renderHtmlDossier` signatures fixed in Task 1, referenced unchanged later; `exportDossier(storeRoot, opts)` shared core function introduced in Task 5 (CLI refactored to use it — Task 5 includes CLI rewire, no behavior change).
- Known builder judgment left to execution: exact SVG layout algorithm (must stay deterministic + dependency-free); question-index preset wording.
- Estimation: Tasks 1–3 are the bulk (pure functions + tests); 4–5 thin wrappers; 6–9 are run-and-record tasks.