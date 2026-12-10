# Phase 4 Design — wg-implement: Spec-Driven Implementation + Behavior Equivalence Verification

Status: **pending owner approval** (HARD-GATE: no product code is written before approval)
Date: 2026-12-07
Depends on: `docs/superpowers/specs/2026-12-06-wagui-design.md` (§Phase 4, D1/D5/D8/D9/D11); Phase 3a/3b fully complete (REPORT-phase3.md, Phase 3 COMPLETE).
Locked decisions: implementation language = **TypeScript** (owner, 2026-12-07); equivalence oracle = **official GNU sed testsuite** (D9).

---

## 1. Goal (exit criteria, aligned verbatim with the design document)

> "End-to-end 'GNU sed subset → specs → new implementation' demonstrated: the new implementation passes the official GNU sed testsuite at a registered baseline rate, plus an old-vs-new behavior comparison report; the same pipeline reruns fully automatically on cJSON (CI)."

Broken down into checkable conditions:

| # | Condition | Evidence form |
|---|---|---|
| E1 | Driven from the sed spec store (203 confirmed specs), implement a TypeScript `sed` CLI in `implementations/sed/` | CLI passes the harness (§3) |
| E2 | Passes the official GNU sed testsuite at or above the "registered baseline rate" | `implementations/sed/tests/harness-report.json` + registration procedure (§3.3) |
| E3 | Old-vs-new behavior comparison report (list of differing outputs from both implementations on identical inputs + verdicts) | `spike/runs/phase4/equivalence-report.md` (auto-generated) |
| E4 | The same pipeline reruns fully automatically on cJSON (CI) | `.github/workflows/` (repo currently has no CI; needs to be created) + cJSON reference implementation or record/replay baseline |
| E5 | On failure, spec problems are written back to the store (contradiction → `under_review`, never silently worked around) | wg-implement skill steps + auditable events.jsonl |

## 2. Workstream grouping (6 workstreams)

| WS | Content | Deliverables |
|---|---|---|
| 4a | Equivalence oracle infrastructure: sed 4.10 pinned build recipe + testsuite harness (no-dejagnu shim) | `implementations/sed/tools/build-reference.sh`, `tools/run-testsuite.sh`, baseline JSON |
| 4b | Characterization record/replay framework | `packages/core/src/charlib/` (record/replay + corpus format) + CLI `scripts/characterize.ts` |
| 4c | `wg-implement` skill (the fifth skill) | `skills/wg-implement/SKILL.md` |
| 4d | The sed new-implementation body (bulk) | `implementations/sed/src/` (TS package + POSIX regex module + CLI shim) |
| 4e | Equivalence report + baseline registration | `spike/runs/phase4/equivalence-report.md`, baseline registration commit |
| 4f | cJSON CI smoke | `.github/workflows/ci.yml` + cJSON-side record/replay baseline |

Ordering dependencies: 4a → 4b → (4c ∥ 4d) → 4e → 4f. Every 4d phase is driven by the 4c skill, with 4a/4b as gates.

## 3. Equivalence oracle (4a) — measured ground, not assumptions

Verified facts (2026-12-07 spike):

- `spike/targets/sed/` = full GNU sed 4.10 source + official testsuite (75 `.sh` files + `.inp/.exp/.out` fixtures + `init.sh` + `Coreutils.pm`).
- VPATH build works: `mkdir /tmp/sed410-build && cd /tmp/sed410-build && <repo>/spike/targets/sed/configure --quiet && make -j`; binary = `sed/sed`, `--version` = "(GNU sed) 4.10". (Only warning: no xattr support, harmless.)
- **No dejagnu/runtest needed**: testsuite scripts source `testsuite/init.sh` and use `path_prepend_ ./sed`; a PATH shim pointing at the candidate binary, `srcdir` pointing at the source tree, and per-script `timeout` execution suffice.
- 9-script sample measurement: pinned 4.10 = 30 PASS / 6 fail / 0 error; system sed 4.9 = 30 PASS / 0 fail / 6 error. Both seds fail the same set of 8-bit/binary family scripts (4.9 with `framework_failure_`) → **environment-dependent** (locale/8-bit support), not a version difference.

Design decisions:

1. **The baseline is based on the pinned 4.10 build**, not the system sed (system version drift is not reproducible). `build-reference.sh` is responsible for the VPATH build into `implementations/sed/.reference/` (gitignored) or `/tmp` (optional), recording sed version + configure flags + git/dirty state into the baseline JSON.
2. **Harness script** `tools/run-testsuite.sh <sed-binary>`: executes each `.sh` (isolated cwd, `srcdir` injection, PATH shim, per-script timeout), outputs a `{total, pass, fail, error, skipped, failures:[names], per-script detail}` JSON.
3. **Exclusion list (documented, never silent)**: environment-dependent failures (measured: 6 8-bit family scripts failing on both seds) are recorded in `tools/exclusions.json`, each with the exclusion reason + measured evidence. Registered baseline rate = pass / (total − excluded). List contents are determined by the first honest measurement; the owner confirms at baseline registration (§3.3).
4. **Registered baseline**: the numbers from the first harness run after the new implementation (4d) is complete, together with the exclusion list and reference build fingerprint, are committed as `implementations/sed/tests/baseline.json`. Thereafter the CI gate = new-implementation pass rate ≥ registered rate (E2); the reference sed itself is also rerun periodically to guard against environment drift.

## 4. Characterization record/replay (4b)

The design document requires a "characterization-test recording/replay framework". Definitions:

- **Record**: feed inputs to the old behavior (pinned 4.10), recording `(argv, stdin, exit code, stdout, stderr)` → corpus JSONL.
- **Replay**: feed the same inputs to the new implementation, comparing item by item; output differences are classified (stdout/stderr/exit).
- Corpus sources (two layers):
  1. testsuite's own fixtures (`.inp` + argv parsed from scripts) — limited but high quality;
  2. **bounded generation**: mechanically generate inputs from the EARS statements of the 203 sed specs (regex fragments × flag combinations, fixed seed, capped total), covering the spec surface rather than only the testsuite surface.
- Placement: `packages/core/src/charlib/` (pure deterministic, D5); CLI `scripts/characterize.ts` (record/replay/report subcommands). The E3 report = replay differences auto-generated into markdown.
- cJSON side (E4): record/replay of cJSON CLI/library calls using the same framework; cJSON has no official testsuite, so the baseline = a record corpus against the reference cJSON (a cJSON store with 133 specs was built during the spike; its E2E scripts can be reused to produce inputs). CI smoke = full replay comparison + one minimal reference call chain.

## 5. New implementation body (4d) — TypeScript sed

- Location: `implementations/sed/` (new pnpm workspace package `@wagui/sed`, or a standalone package — decided at plan time); the CLI entry outputs an executable `sed` shim (`bin/sed`) for the harness/PATH shim to use directly.
- **POSIX regex module** (standalone, `src/posix-regex/`): TS-native `RegExp` ≠ POSIX BRE/ERE (no `\{n,m\}`, different back-reference semantics, no POSIX leftmost-longest requirement — but sed only uses leftmost-first/longest, so the difference is limited). Decision: **bring our own POSIX-semantics regex engine** (BRE/ERE preprocessing + conversion layer + own matcher if needed), validated with the GNU sed official testsuite regex scripts + the 4b corpus. This is the biggest technical risk of the TypeScript route, listed as the first 4d phase (gate: the regex-family corpus must pass fully before continuing to CLI features).
- Scope = **the functional surface of the 203 store specs** (BRE/ERE, s///, g/N flags, addresses, t/T/b branching, i/e/w, etc., per the store); testsuite cases beyond scope go on the exclusion list (same §3.3 procedure, documented reasons).
- Each implementation phase is driven by the `wg-implement` skill (§6); phase definitions (detailed at plan time): POSIX regex → script parse/execution model → command set (grouped by store impl specs) → CLI I/O (-n, -e, -f, multi-file).

## 6. `wg-implement` skill (4c)

`skills/wg-implement/SKILL.md`, pattern aligned with wg-spec (playbook steps + iron rules + report commit):

1. Prerequisites: run directory + store path + phase list (from the plan).
2. Iron rules (same lineage as existing skills): spec writes only via the store API, never edit specs/ directly; contradiction → `under_review`, **never silently work around** (D5 lineage: core is purely deterministic, LLM only at the skill layer); at the end of each phase run gates (lint/test/coverage + 4a harness + 4b replay subset).
3. Phase failure procedure: if the failure cause is a spec problem (contradiction/gap/ambiguity) → write back to the store (`under_review` + event log), mark the phase blocked, do not force a workaround; a pure implementation bug → fix + rerun gates.
4. Deliverables: a gate report section per phase; at run end commit `implementations/sed/tests/harness-report.json` + equivalence report.
5. Reuse `packages/core/src/run/ledger.ts` for phase/batch tracking (same structure as the mining checkpoint).

## 7. CI (4f)

- The repo currently has **no `.github/`** — this phase creates it.
- `.github/workflows/ci.yml`: pnpm install → build → `pnpm -r test` (the current core+mcp 149 tests must not regress) → sed reference build (cached) → full 4a harness run → 4b cJSON replay smoke → upload report artifacts.
- Gate semantics: test suite green + cJSON replay 100% (E4); sed new-implementation pass rate ≥ registered baseline (E2) exists as a CI job and reports (informational until 4d completes, then converted to a hard gate).

## 8. Risks and open items (points the owner may want to change)

| # | Risk/decision | My default | Alternative |
|---|---|---|---|
| R1 | Effort of the own POSIX regex engine | First 4d phase, gate locked | Reduce scope: only the regex subset used by the store |
| R2 | Baseline rate threshold | Owner sets after the first honest measurement | Target 100% directly (minus the exclusion list) |
| R3 | Exclusion list size | Two categories — environment-dependent + out-of-scope, per-script documented reason | Owner confirms batch by batch |
| R4 | Corpus generation total cap | Set at plan time (suggest ≤ 5k records, fixed seed) | Run only testsuite fixtures |
| R5 | Whether `implementations/sed` joins the pnpm workspace | Yes (reuses gates) | Standalone package to reduce coupling |

## 9. Out of scope (explicitly excluded)

- No formal checker integration (the design document marks it optional-later; the Specula route is preserved).
- No Phase 5 languages (Rust/Perl/Bash/PHP/Ruby, D11).
- Do not touch closed Phase 3 stores/runs (read-only dependency).
- Do not fix the `_handle_long_word` gap or blind-test Q8 (recorded; the owner is handling separately).

## 10. Effort estimate (detailed at plan time)

4a small (scripts already verified); 4b medium (charlib + generator); 4c small (skill document + ledger reuse); **4d large** (regex engine + sed body, expected to take more than half of Phase 4); 4e small; 4f medium (first CI build + cJSON side).

---

*Builder self-check: this document was self-reviewed by the implementer (acp_delegate is unavailable in this environment; following the Phase 3a-3 approach). Review focus: §3 baseline procedure auditability, §5 R1 regex risk mitigation, §8 open items requiring owner input.*