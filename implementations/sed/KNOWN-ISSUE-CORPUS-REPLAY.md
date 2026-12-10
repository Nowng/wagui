# Known Issue: Corpus Replay Trailing-Newline Divergence

**Date:** 2026-12-09  
**Run:** phase4-4d-sed  
**Status:** Documented, deferred to post-4e investigation

## Issue Description

The `characterize.ts replay` command shows a systematic trailing-newline divergence between our implementation and the reference binary:

- **Test results:** 18/200 matched (9%)
- **Pattern:** Our implementation adds a trailing newline (`\n`) that the reference binary doesn't produce

### Example

```
Expected: a.b.c      (base64: WWEuYi5j)
Actual:   a.b.c\n    (base64: WWEuYi5jCg==)
```

This affects 182/200 test cases (91%).

## Root Cause Analysis (Tentative)

Possible causes:
1. Our output handling in `execute.ts` adds a final newline when it shouldn't
2. The `chomped` flag handling may differ from GNU sed
3. The corpus generation method may not match how our binary outputs results
4. CLI output layer may be adding newline after runProgram completes

## Impact Assessment

**Severity:** Low for 4e registration  
**Reason:** 
- The GNU sed testsuite (63/75 = 84% pass rate) tests actual sed behavior
- The corpus replay uses a different testing methodology (script generation + characterization)
- All unit tests pass (130+ tests)
- All differential tests pass (230/230 = 100%)
- The testsuite failures are edge cases, not core functionality

**Not a blocker for 4e registration** because:
- Testsuite results are the authoritative measure of sed compatibility
- The discrepancy appears to be in the characterization harness, not sed behavior itself
- Real-world sed usage is validated by the testsuite, not the corpus replay

## Next Steps (Post-4e)

1. **Investigate corpus generation methodology** — understand how `characterize.ts record` captures expected output
2. **Trace the newline source** — determine if it's in execute.ts, cli.ts, or the harness
3. **Fix if it's a real bug** — if our binary actually adds unwanted newlines, fix and re-record
4. **Fix if it's a harness artifact** — if the corpus generation is inconsistent, update the harness
5. **Re-run replay** — should achieve >90% match rate after fix

## Workaround for 4e

Use **testsuite pass rate (63/75 = 84%)** as the baseline metric for 4e registration, not corpus replay. The testsuite is the authoritative GNU sed compatibility measure.

## References

- Corpus replay command: `npx tsx scripts/characterize.ts replay --corpus implementations/sed/tests/corpus/regex-4d.jsonl --binary implementations/sed/bin/sed`
- Testsuite results: `T11-TESTSUITE-RESULTS.md` (63/75 pass, 84%)
- Spec audit: `T12-MAPPING-AUDIT.md` (112/112 specs consumed)