# Phase 0 Spike Report — wagui

Date: 2026-12-06. Branch: `phase0-spike`.
Spec: `docs/superpowers/specs/2026-12-06-wagui-design.md`.
Plan: `docs/superpowers/plans/2026-12-06-wagui-phase0-spike.md`.

Question the spike answers: can a small LLM, driven by tree-sitter facts and
a citation verifier, produce EARS candidate requirements over real legacy C
code that survive automated verification at ≥ 90%?

## 1. Citation verification pass rate

Exit criterion: ≥ 90% of candidates pass citation verification
(file exists, line range valid, digest matches the real bytes after
backfill from extraction facts).

| Round | Target | Candidates | Passed | Rate | Verdict |
|-------|--------|-----------|--------|------|---------|
| 1 | GNU sed 4.10, `sed/execute.c` | 24 | 24 | 1.00 | PASS |
| 2 | cJSON, `cJSON.c` + `cJSON_Utils.c` | 10 | 10 | 1.00 | PASS |
| **Combined** | | **34** | **34** | **1.00** | **PASS** |

Verifier: `spike/scripts/verify.ts` with `--backfill-digest` (digests are
copied from facts by path + line overlap; the model never writes digests).
Logs: `spike/runs/2026-12-06/verify-log.md`.

## 2. Failure modes (only post-backfill failures count)

| # | Failure mode | Survives backfill? | Mitigation |
|---|--------------|--------------------|------------|
| 1 | tree-sitter ERROR nodes swallow whole functions when `#if/#else/#endif` branches contain unbalanced braces (sed `do_list` idiom; ~800 lines lost in `execute.c` on first run) | Yes — lost facts cannot be cited at all | **Fixed** (commit 31b2e4e): recurse into ERROR children, emit recovered declarations. Residual: genuinely malformed fragments (e.g. `do_list` raw text) still unrecovered. |
| 2 | Range drift — model restates line numbers from memory | No — backfill matches by range; drift fails verification instead of passing | Prompt requires verbatim copy of `startLine`/`endLine` from facts. Zero occurrences in 34 candidates. |
| 3 | Digest hallucination — model invents a digest | No — candidates carry `digest: ""`; verifier backfills; unmatched citation keeps empty digest and fails | By design. Zero occurrences. |
| 4 | Statement–source mismatch — statement is structurally citable but does not truthfully describe the cited code | **Yes — undetectable by the verifier** | Mitigation is process, not tooling: semantic review of candidates before they enter the spec lifecycle. Spot-checked all 34 this spike; all faithful. This is the main residual risk for Phase 1. |
| 5 | Ambiguous fact ids (`name@line` for anonymous/pointer declarators) | No | Not hit in either round; keep an eye on C++/Java where anonymous functions are common. |

## 3. Measurements

**Candidate generation (one module, `sed/execute.c`):**
- Wall clock: a few minutes per round (single model turn + tool calls).
- Approximate tokens: prompt ~1.9K chars + selected facts ~16K chars
  (~4–5K tokens) in, ~3.5–9K chars of JSON out per round.
- No retries needed; all candidate JSON parsed first attempt.

**Facts extraction timing (per file, this machine):**

| Target | Files | p50 | p95 | max | total |
|--------|-------|-----|-----|-----|-------|
| sed | 494 | 1.0ms | 13.1ms | 95.7ms (`lib/dfa.c`) | 1.85s |
| cJSON | 76 | 0.8ms | 23.1ms | 134.9ms (`testunity.c`, generated) | 0.38s |

No file exceeds 5000 lines; extraction is a non-issue for scale.
Core sed subset (`sed.c`, `compile.c`, `execute.c`): 22/44/57 facts,
5.0/27.8/27.6ms — all produce function nodes without crashing. ✅

## 4. Model-correction recommendation

Not applicable — both rounds cleared the 90% threshold without correction.
For the record, had the rate been < 90%, the spec §12 risk table maps the
causes as: prompt failures → tighten the EARS prompt and few-shot examples;
extraction-granularity failures → adjust fact node boundaries (function vs
block); digest-definition failures → revisit the line-normalization rule in
`computeDigest`. None of these levers was needed.

## 5. Conclusion

**GO.** The pipeline (tree-sitter facts → digest backfill → EARS candidate
generation → citation verification) works end-to-end on real C code at
100% verification rate, far above the 90% exit criterion. Extraction
performance is a non-issue (seconds for a full legacy tree).

Carry into Phase 1:
1. **Semantic review is mandatory** — the verifier checks structure, not
   truthfulness (failure mode 4).
2. **Preprocessor-heavy code needs the ERROR-recovery path** tested on more
   real-world C (failure mode 1 residual).
3. Multi-language coverage (Go/Java/Python/TS/JS grammars) is installed but
   unproven — Task 9's registry work should include a smoke extraction per
   language before Phase 1 depends on it.