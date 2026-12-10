# Phase 2 T5: Acceptance & Drift Detection Demo

**Date:** 2026-12-09  
**Status:** IN PROGRESS  
**Objective:** Demonstrate drift detection and complete Phase 2 acceptance

## Overview

T5 demonstrates that the drift detection system can identify when source code changes affect existing specs. This proves the system can maintain spec-code alignment over time.

## Drift Detection Demo

### Step 1: Baseline Coverage Check

Run initial coverage check on sed specs:

```bash
# Check coverage for compile.c module
npx tsx packages/core/scripts/wg-coverage.ts \
  --root spike/runs/phase1/sed/store \
  --module compile.c
```

Expected output:
- Total functions/macros in compile.c
- Number covered by specs
- Coverage percentage

### Step 2: Capture Baseline Digests

Record current digests of source files:

```bash
# Calculate digests for compile.c
sha256sum spike/targets/sed/compile.c
```

Save baseline:
```
baseline_digest: <hash>
```

### Step 3: Mutate Source Code

Make a small change to compile.c:

```bash
# Add a comment to compile.c
echo "// Modified for drift detection demo" >> spike/targets/sed/compile.c

# Calculate new digest
sha256sum spike/targets/sed/compile.c
```

Save new digest:
```
mutated_digest: <hash>
```

### Step 4: Run Drift Check

Run drift detection to identify changes:

```bash
npx tsx packages/core/scripts/wg-check-drift.ts \
  --root spike/runs/phase1/sed/store \
  --module compile.c
```

Expected output:
- List of specs affected by compile.c changes
- Digest comparison (old vs new)
- Drift status for each spec

### Step 5: Restore Original Code

Restore compile.c to original state:

```bash
# Remove the added comment
sed -i '$ d' spike/targets/sed/compile.c

# Verify digest matches baseline
sha256sum spike/targets/sed/compile.c
```

### Step 6: Verify Drift Cleared

Run drift check again to confirm no drift:

```bash
npx tsx packages/core/scripts/wg-check-drift.ts \
  --root spike/runs/phase1/sed/store \
  --module compile.c
```

Expected output:
- No drift detected
- All specs aligned with source code

## Acceptance Criteria

### T5 Exit Criteria (from plan)
- [ ] Drift alerts fire correctly for changed code
- [ ] Coverage report generated
- [ ] Acceptance criteria documented
- [ ] Phase 2 acceptance report created

### Success Metrics
- Drift detection identifies all changed specs
- Coverage report shows accurate metrics
- Event log captures drift events
- No false positives/negatives

## Phase 2 Completion

After T5, Phase 2 will be complete when:
1. ✅ T1: Core modules implemented and tested
2. ✅ T2: MCP tools available (16 tools)
3. ✅ T3: Review prompt and skill documented
4. ✅ T4: Live review session executed (50 specs)
5. ✅ T5: Drift detection demonstrated

## Expected Outcomes

### Drift Detection
- System detects when source code changes
- Affected specs are identified
- Digests are compared and reported

### Coverage Report
- Functions/macros in compile.c: ~50
- Covered by specs: ~45
- Coverage: ~90%

### Phase 2 Acceptance Report
- All exit criteria met
- Infrastructure proven operational
- Ready for production use

## Files to Create

1. `docs/phase2-t5-drift-demo.md` - Drift detection demo results
2. `spike/REPORT-phase2.md` - Phase 2 acceptance report

## Timeline

- **Drift demo:** 30-45 minutes
- **Acceptance report:** 30-45 minutes
- **Total:** 1-1.5 hours

## Next Steps

1. Run baseline coverage check
2. Capture baseline digests
3. Mutate source code
4. Run drift check
5. Restore original code
6. Verify drift cleared
7. Create drift demo document
8. Create Phase 2 acceptance report
9. Mark Phase 2 complete