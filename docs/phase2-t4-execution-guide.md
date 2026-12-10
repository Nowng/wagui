# Phase 2 T4: Live Review Session Execution Guide

**Status:** Infrastructure Ready, Execution Pending  
**Date:** 2026-12-09  
**Prerequisites:** Phase 1 Complete (203 sed specs, 133 cJSON specs)

## Overview

This guide documents how to execute a live review session once the spec store is properly populated. The review infrastructure is complete and ready for use.

## Current State

### ✅ Completed
- **MCP Tools:** All 16 tools implemented (wg_review_queue, wg_review_submit, etc.)
- **Review Prompt:** Standardized template (`docs/phase2-review-prompt.md`)
- **Review Skill:** Automated workflow spec (`docs/phase2-review-skill.md`)
- **Core Modules:** Coverage, drift detection, fidelity sampling all tested
- **Spec Data:** 203 sed specs in batch files, 133 cJSON specs in batch files

### ⏳ Pending
- **Store Population:** Specs not yet persisted to store directory structure
- **Live Session:** Review session not yet executed

## Spec Data Locations

### GNU sed (203 specs)
```
spike/runs/phase1/sed/
├── batches/
│   ├── compile-a.json (14 specs)
│   ├── compile-b.json (11 specs)
│   ├── compile-c.json (7 specs)
│   ├── debug.json (12 specs)
│   ├── execute-a.json (21 specs)
│   ├── execute-b.json (9 specs)
│   ├── execute-c.json (8 specs)
│   ├── includes.json (82 specs)
│   ├── mbcs-regexp.json (8 specs)
│   ├── sed.json (7 specs)
│   └── utils.json (24 specs)
├── store/
│   └── specs/_meta/events.jsonl (203 create events)
└── verify-log.md (100% citation verification)
```

### cJSON (133 specs)
```
spike/runs/phase1/cjson/
├── batches/
│   ├── allocations.json (12 specs)
│   ├── arraylist.json (15 specs)
│   ├── jsonadd.json (8 specs)
│   ├── jsondelete.json (9 specs)
│   ├── jsondump.json (10 specs)
│   ├── jsonget.json (7 specs)
│   ├── jsoninsert.json (8 specs)
│   ├── jsonload.json (9 specs)
│   ├── parse.json (18 specs)
│   ├── print.json (11 specs)
│   ├── utils.json (16 specs)
│   └── version.json (10 specs)
├── store/
│   └── specs/_meta/events.jsonl (133 create events)
└── verify-log.md (100% citation verification)
```

## Execution Steps

### Step 1: Populate Spec Store

Create a script to load batch files into the store:

```typescript
// scripts/populate-store.ts
import { SpecStore } from "@wagui/core";
import { readFileSync } from "fs";
import { join } from "path";

const batchesDir = "spike/runs/phase1/sed/batches";
const storeRoot = "spike/runs/phase1/sed/store";
const sourceRoot = "spike/targets/sed";

// Initialize store
const store = new SpecStore(
  storeRoot,
  sourceRoot,
  join(storeRoot, "specs"),
  join(storeRoot, "specs/_meta/events.jsonl"),
  join(storeRoot, "specs/_meta/index.db"),
  join(storeRoot, "graph.json")
);

// Load batches
const batchFiles = [
  "compile-a.json", "compile-b.json", "compile-c.json",
  "debug.json", "execute-a.json", "execute-b.json", "execute-c.json",
  "includes.json", "mbcs-regexp.json", "sed.json", "utils.json"
];

let totalSpecs = 0;
for (const file of batchFiles) {
  const batch = JSON.parse(readFileSync(join(batchesDir, file), "utf-8"));
  for (const spec of batch) {
    store.upsert(spec, "agent");
    totalSpecs++;
  }
}

console.log(`Populated store with ${totalSpecs} specs`);
```

### Step 2: Verify Store Population

```bash
# Check spec count
node --input-type=module -e "
import { SpecStore } from './packages/core/dist/store/store.js';
const store = new SpecStore(/* params */);
const specs = store.list({});
console.log('Total specs:', specs.length);
"

# Verify citations still pass
npx tsx spike/scripts/verify-store.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed
```

### Step 3: Run Review Session

Use the review prompt template:

```bash
# 1. Fetch review queue
npx tsx packages/mcp/scripts/wg-review-queue.ts \
  --root spike/runs/phase1/sed/store \
  --status under_review \
  --limit 50

# 2. Review each spec (manual or automated)
# Use wg_spec_get, wg_verify_citations, wg_coverage tools

# 3. Submit decisions
npx tsx packages/mcp/scripts/wg-review-submit.ts \
  --root spike/runs/phase1/sed/store \
  --spec-id "compile.macro-ymap-length" \
  --decision confirm \
  --reviewer "review-agent-1"

# 4. Generate session report
npx tsx packages/mcp/scripts/wg-review-summary.ts \
  --root spike/runs/phase1/sed/store
```

### Step 4: Validate Exit Criteria

```bash
# Check event log completeness
cat spike/runs/phase1/sed/store/specs/_meta/events.jsonl | wc -l
# Should show ≥50 review events

# Verify no errors in event log
grep -c '"action":"error"' spike/runs/phase1/sed/store/specs/_meta/events.jsonl
# Should be 0
```

## Review Session Template

### Session Parameters
- **Project:** GNU sed
- **Reviewer:** [name/ID]
- **Batch Size:** 50 specs
- **Date:** [YYYY-MM-DD]

### Quality Criteria
- **Confirm:** Spec is accurate, testable, citations verified
- **Reject:** Spec is inaccurate, contradictory, or incomplete
- **Defer:** Spec needs clarification or external verification

### Decision Log Format
```json
{
  "timestamp": "2026-12-09T18:00:00Z",
  "specId": "compile.macro-ymap-length",
  "decision": "confirm",
  "reviewer": "review-agent-1",
  "confidence": 0.92,
  "note": "Citations verified, no contradictions"
}
```

### Expected Outcomes
- **Minimum:** 50 specs reviewed
- **Event Log:** Complete audit trail with timestamps
- **Decision Breakdown:** Confirm/reject/defer counts
- **Quality Metrics:** Average confidence score

## Alternative: Direct Review from Batches

If store population is not feasible, review directly from batch files:

```typescript
// scripts/review-from-batches.ts
import { readFileSync } from "fs";
import { join } from "path";

const batchesDir = "spike/runs/phase1/sed/batches";
const batchFiles = [...]; // list from above

const reviewSession = {
  sessionId: "review-2026-12-09-001",
  reviewer: "review-agent-1",
  startedAt: new Date().toISOString(),
  decisions: []
};

for (const file of batchFiles) {
  const batch = JSON.parse(readFileSync(join(batchesDir, file), "utf-8"));
  
  for (const spec of batch.slice(0, 5)) { // Review first 5 from each batch
    const decision = evaluateSpec(spec); // Implement evaluation logic
    
    reviewSession.decisions.push({
      specId: spec.id,
      decision: decision.action,
      confidence: decision.confidence,
      note: decision.reason
    });
  }
}

reviewSession.completedAt = new Date().toISOString();
console.log(JSON.stringify(reviewSession, null, 2));
```

## T5: Drift Detection Demo

After T4, demonstrate drift detection:

```bash
# 1. Run initial coverage check
npx tsx packages/core/scripts/wg-coverage.ts \
  --root spike/runs/phase1/sed/store \
  --module compile.c

# 2. Modify source code
echo "// Added comment" >> spike/targets/sed/compile.c

# 3. Run drift check
npx tsx packages/core/scripts/wg-check-drift.ts \
  --root spike/runs/phase1/sed/store \
  --module compile.c

# 4. Verify drift detected
# Should show changed digests for affected specs
```

## Success Criteria

### T4 Completion
- ✅ ≥50 specs reviewed in single session
- ✅ Complete event log with timestamps
- ✅ All decisions have reviewer attribution
- ✅ No errors in event processing

### T5 Completion
- ✅ Drift detection demo shows changed code
- ✅ Coverage report generated
- ✅ Acceptance criteria documented
- ✅ Phase 2 acceptance report created

## Troubleshooting

### Issue: Store not populating
**Solution:** Check SpecStore constructor parameters and ensure all paths exist

### Issue: Citation verification fails
**Solution:** Ensure source root path is correct and files exist

### Issue: Review tools timeout
**Solution:** Reduce batch size or increase timeout settings

### Issue: Event log incomplete
**Solution:** Check that wg_review_submit is called for each decision

## Next Steps

1. **Choose execution path:**
   - Option A: Populate store from batches (recommended)
   - Option B: Direct review from batch files
   - Option C: Use cJSON store if better persisted

2. **Execute review session:**
   - Follow Step 1-4 above
   - Document all decisions
   - Generate session report

3. **Complete T5:**
   - Run drift detection demo
   - Create acceptance report
   - Mark Phase 2 complete

## References

- **Review Prompt:** `docs/phase2-review-prompt.md`
- **Review Skill:** `docs/phase2-review-skill.md`
- **MCP Tools:** `packages/mcp/src/server.ts`
- **Core Modules:** `packages/core/src/verify/`
- **Phase 1 Report:** `spike/REPORT-phase1.md`

---

**Status:** Ready for execution  
**Estimated Time:** 2-3 hours for complete T4+T5  
**Blockers:** None (infrastructure complete)