# Phase 3 Acceptance Report — Smart Mining, Portability Proof, Delivery Layer

Date: 2026-12-07 · Branch: `main` (all feature branches merged and deleted) · Design: `docs/superpowers/specs/2026-12-06-wagui-phase3-design.md` · Plans: `docs/superpowers/plans/2026-12-06-wagui-{3a1-orchestrator,3a2-curl-portability}.md`, `docs/superpowers/plans/2026-12-07-wagui-3a3-python-extractor.md`

**Status: Phase 3 complete — 3a (smart mining + portability proof) and 3b (delivery layer) both done.**

## Exit criteria — measured (3a)

| Criterion (design §3a) | Measured | Verdict |
|---|---|---|
| Orchestrated run end-to-end, BOTH targets | curl: 13 batches; tabulate: 16 batches — each mined → prescreened → upserted → gated → owner-decided → committed | PASS |
| Citations rate 1.0 | curl 373/373 rate 1; tabulate 412/412 rate 1 (verify-store per batch, 0 failed items in either run) | PASS |
| Drift clean at close | curl {clean 373, unverifiable 0, driftCount 0}; tabulate {clean 412, unverifiable 0, driftCount 0} | PASS |
| Interrupted-rerun test passing (no state loss) | curl: T5 rerun-safety test + restores `3302dea`/`874ff6e`, ledger 13/13 decided; tabulate: ledger 16/16 decided 0 pending, idempotent upsert re-runs, 3-item reset restored/re-confirmed | PASS |
| Human effort confined to batch decisions | 13 + 16 owner confirmations in chat; prescreen reports are checkbox triage only | PASS |
| Budget ledger per-run accounting | curl-3a2-01: 13 batches, mined sum 661, 13/13 confirmed; tabulate-3a3-01: 16 batches, mined sum 1312 (field-semantics drift, carry item 3), 16/16 confirmed; per-batch adopted counts in verify-logs | PASS |
| Protocol proof: real manifest through `extractors/` + `wg_scan`, own verify-log | `extractors/python/manifest.json` (name `wagui-python-ast`, command `python3`); exercised via core `scanWithExtractor` + MCP `wg_scan` extractor path + `extract-external.ts` CLI; live re-run reproduced 412 facts; verify-log § Extractor protocol proof | PASS |
| Fidelity sampling | curl 20/20 seed `curl-3a2-01`; tabulate 42/42 seed `tabulate-3a3-01` — both rate 1.00 | PASS |

Anti-goals held: no hallucinated citation reached a reviewer (digest backfill `--facts` loud-fail + rate-1.0 gate before every presentation; zero failed citations across both runs); no budget blowup (batch cap ≤ 40, checkpoint ledger, coverage-driven scope).

## What shipped

### 3a-1 Orchestrator (`wg_reverse_run`)

- **core** — `run/ledger.ts` checkpoint ledger (init/record/status; `c4702be`); mining backlog planner (`1599869`); pre-screen report renderer (`9ea757e`).
- **CLI scripts** — `spike/scripts/{checkpoint,plan-mining,prescreen-report,verify-store,close-run,extract-external,extract}.ts`; `close-run.ts` = fidelity sample + event audit + drift, exit 0 only when rate is 1 (`c080684`, `2df1f48`).
- **Skill** — `skills/wg-reverse-run/SKILL.md` orchestrator playbook (`39ad1f3`).
- `.wagui/` pipeline state gitignored — ledger stays local (`4a45037`).

### 3a-2 Target (a): curl — scale + preprocessor stress

- Vendored **curl 8.23.0** tarball, sha256 `8dadd7d2…e6c5` recorded in `spike/targets/curl-8.23.0.tar.xz.sha256.local` (curl.se publishes no sidecar).
- 13 batches → **373 specs, all confirmed**; facts 556 (325 fn + 48 macro + 173 include + 10 block artifacts); coverage gate 373 ≥ 200 met.
- Known tree-sitter-c friction absorbed as extractor backlog, not silent skips (attribute-macro split declarations, ERROR-region artifact naming).
- Evidence: `spike/runs/phase3/curl/verify-log.md`, `spike/runs/review/curl-session-1.md`, `curl-close.md`, prescreens 00–12.

### 3a-3 Target (c): Python via external extractor protocol — tabulate

- **Extractor protocol, first real consumer**: `extractors/python/{manifest.json,extract.py}` — stdlib-`ast`, no tree-sitter, no native builds (`fcfcf76`); core `scanWithExtractor` persists external facts as a FactsFile (`765f3ca`); MCP `wg_scan` accepts extractor manifests, `wg_coverage` kind += `class` (`1deb696`); CLI `extract-external.ts` (`ac83c6e`, repoRoot-relative paths `5df606b`); `packages/core/src/facts/__tests__/external.test.ts` 4/4.
- **Kind generalization is additive** (design risk "protocol generalization breaks C path" mitigated as planned): sed/cJSON/curl stores re-verified after the change — 206/206, 191/191, 373/373 citations rate 1, drift clean, original verify-logs still hold.
- Vendored **tabulate 0.10.0** via PyPI sdist, sha256 `e2cfde8f…60d` (owner-approved swap at `bc463d8` — GitHub git/https egress blocked in this environment).
- 16 batches → **412 specs, all confirmed** (408 fn + 4 class facts over 10 files); coverage 407/408 (single recorded gap, carry item 2); event audit 866.
- Evidence: `spike/runs/phase3/tabulate/{verify-log.md,close.md}`, `spike/runs/review/tabulate-session-1.md`, prescreens 00–15.

## Corpus totals

**1,121 confirmed spec items** — sed 203, cJSON 133, curl 373, tabulate 412 — across 4 projects and 2 languages (C, Python), all with digest-verified citations and clean drift. Test suite at 3b close: **149/149** (core 133 across 25 files, mcp 16).

## Owner rulings applied during the phase

1. Three threads sequenced as 3a → 3b; portability split (a)+(c) (design §Intent, m02929–m02932).
2. curl 8.23.0 as 3a-2 target; tabulate swappable — PyPI sdist swap approved when GitHub egress proved blocked (`bc463d8`).
3. `_handle_long_word` residual range gap: **record, do not fix** (m06367; `spike/runs/phase3/tabulate/close.md` § Residual backlog).
4. 3a-3 branch finished by local merge to `main` (m06526); `phase3a3-python` merged fast-forward `3ad9632..39c294e` and deleted.

## Iron rules upheld

Mined items entered `under_review` only and never self-confirmed; every `confirmed` came from an owner chat decision through store transitions (29 batch decisions total); `events.jsonl` is authoritative for status in all audits; rate-1.0 gate ran before every human presentation; unknowns were never silently filtered (quarantine list stayed empty — 0 failed citations in both runs).

## Known gaps and carry items

1. **Upsert rerun-safety status regression** (hit twice): content-only re-upsert resets `confirmed` → `under_review` (curl batch-09: 40 items; tabulate batch-09 fix `e9f9257`: 3 items). Both restored and re-confirmed. Fix belongs in the upsert pipeline: preserve prior status on content-only updates.
2. **`_handle_long_word` residual range gap** — spec cites 2785-2832 vs true 2785-2838 (`tabulate/__init__.py`); recorded, owner: do not fix; fix opportunistically on next tabulate touch.
3. **Checkpoint `mined` field semantics drift** — candidates-considered / cumulative / per-batch across batches; normalize ledger schema.
4. **Kind naming divergence** — external extractor emits `class`, generic extractor emits `block` for the same 4 ranges; digests verify against both. Unify naming or document the mapping.
5. **Upsert storeRoot validation** — a doubled root (`…/specs/specs`) was silently accepted and created a nested directory (caught pre-commit, removed). Reject storeRoots without `facts/` or containing nested `specs/`.
6. **Prescreen `--out` convention** — tabulate batches 10–15 landed in `/tmp`, copied to `spike/runs/review/` at close-out; always pass the repo path.
7. **Phase 1 extractor gaps unchanged** — `vbad_prog` (sed compile.c:118-133), `do_list` (sed execute.c:915-968), misnamed `utils_fp_name` fact, overlapping adjacent `#define` ranges; curl artifact-fact naming (`'if 862-865'` etc.).
8. **Confidence uniform 0.7** — per-item confidence scoring still not implemented.
9. **Token-level accounting out of scope** — batch/item counts remain the budget unit.
10. **Decision-ref recording** — some owner decision refs absent from ledger notes (tabulate b02–05, b13–14); session logs mark them as not recorded.

## 3b — delivery layer (complete)

### Exit criteria — measured (3b)

| Criterion (design §3b) | Measured | Verdict |
|---|---|---|
| Dossiers for all 4 targets from **committed data alone** | Regenerated from a `git archive HEAD` clean export (no working-tree state): sed 203, cJSON 133, curl 373, tabulate 412 items — every item `confirmed`; citation spot-check 12/12 PASS (3 items/target × first/middle/last; every `source path:start-end` + sha256 verbatim in generated markdown) | PASS |
| Blind LLM test ≥ 8/10 from the markdown dossier alone | **10/10** — tabulate dossier copied outside the repo (`/tmp/blind/`), 10 structural questions committed **before** the answering run (`d246fb5`, ordering evidence), answers produced by a one-shot `pi -p` subprocess with no conversation context; 42 unique dossier anchors cited by the agent, all verified present in the modules; per-question evidence lines incl. source ground-truth cross-check | PASS |
| Human can navigate the HTML to any confirmed item's citations | Programmatic nav-check on cJSON `index.html`: 133 item anchors = store count; random picks (seed 3) resolve to card regions with sha256 citations; **0 external references** (self-contained, opens via `file://`); status/type/search filters present; 382 digests embedded. Manual browser walk = optional non-blocking follow-up | PASS |

### What shipped

- **3b-1 Dossier renderer + tool** — `DossierItem`/`DossierData` + pure `renderMarkdownDossier`/`renderHtmlDossier` (deterministic, dependency-free inline SVG graph, per-item cards, question index) in `packages/core/src/export/dossier.ts`; shared `exportDossier(storeRoot, opts)` powers both `spike/scripts/export-dossier.ts` (CLI, exit 2 on bad input) and the 14th MCP tool `wg_export_dossier` (missing store/outDir = loud error, never a silent empty dossier); suites grew to 133 core + 16 mcp, all green.
- **Dossier corpus** — `spike/runs/dossier/{sed,cjson,curl,tabulate}/` (README.md + modules + index.html each); `spike/runs/dossier/README.md` records regeneration command + source store HEAD per target (mitigates the dossier-rot risk named in the design).
- **3b-2 Packaging** — root `package.json` gains `version 0.1.0`; `files[]` fixed (added `extractors/`, removed nonexistent `prompts/`); `npm pack --dry-run` = 97.6 kB tarball with extension, 4 skills, extractors, packages, scripts, README; `scripts/setup.sh` + `verify-env.sh` no longer create/check a `.venv` (Python extractor is stdlib-only — system `python3`); `verify-env.sh` green (node v22.22.1, 7 grammars, extractor OK, dist built); README gains a Dossier-export section and corrected tool count.

### Carry items — resolved vs added in 3b

- **Added (1)**: `tabulate.function-afterpoint` store spec has an **empty body** (mining gap — discovered by the blind-test agent, who still answered Q2 correctly from cross-referenced test items). Recorded in `spike/runs/dossier/blind-test.md` evidence; proposed disposition mirrors carry item 2 (record now, re-mine on next tabulate touch) — owner ruling pending.
- **Mitigated**: dossier-rot risk — each dossier's README pins the source store HEAD and the exact regeneration command; the git-archive gate proves committed data alone suffices to reproduce every dossier.
- **Carry items 1–10 above are unchanged** by 3b (none were in scope to fix here).

### Reproduction

Dossiers: regenerate with `npx tsx spike/scripts/export-dossier.ts <storeRoot> --out spike/runs/dossier/<target> --format both`; per-target store HEAD + commands in `spike/runs/dossier/README.md`. Blind test: questions in git history (`d246fb5`), evidence + answers in `spike/runs/dossier/blind-test.md`.

## Reproduction

Per-run logs: `spike/runs/phase1/{sed,cjson}/verify-log.md`, `spike/runs/phase3/{curl,tabulate}/verify-log.md`. Session logs: `spike/runs/review/*-session-1.md`. Checkpoint ledgers live under `<store>/.wagui/checkpoints/` (gitignored — local pipeline state). Regeneration and verification commands are in each verify-log § Reproduction; spec stores and facts are gitignored/regenerable, spec `.md` + `events.jsonl` + `graph.json` are committed. Dossiers under `spike/runs/dossier/` are regenerated from committed stores — commands pinned per target in `spike/runs/dossier/README.md`.