# Wagui Review System: Usage Guide

**Version:** 1.0  
**Date:** 2026-12-09  
**Status:** Production Ready

## Overview

The wagui review system enables collaborative review of code specifications. This guide covers how to populate the spec store, conduct review sessions, use MCP tools, and detect drift.

## Table of Contents

1. [Getting Started](#getting-started)
2. [Populating the Spec Store](#populating-the-spec-store)
3. [Running Review Sessions](#running-review-sessions)
4. [Using MCP Tools](#using-mcp-tools)
5. [Detecting Drift](#detecting-drift)
6. [Best Practices](#best-practices)
7. [Troubleshooting](#troubleshooting)

## Getting Started

### Prerequisites

- Node.js 22+ and pnpm installed
- Repository cloned and built: `pnpm install && pnpm -r build`
- Source code available in `spike/targets/`

### Repository Structure

```
wagui/
├── packages/
│   ├── core/           # Core spec store and verification
│   └── mcp/            # MCP server with 16 tools
├── spike/
│   ├── targets/        # Source code (sed, cJSON)
│   ├── runs/           # Spec store and batches
│   │   └── phase1/
│   │       ├── sed/
│   │       │   ├── batches/     # 11 batch files
│   │       │   ├── store/       # Populated spec store
│   │       │   └── facts/       # Extracted facts
│   │       └── cjson/
│   └── scripts/        # Utility scripts
└── docs/               # Documentation
```

## Populating the Spec Store

### Option 1: Use the Population Script

```bash
# Populate sed store from batch files
node --import tsx spike/scripts/populate-store.ts sed

# Populate cJSON store from batch files
node --import tsx spike/scripts/populate-store.ts cjson
```

**What it does:**
- Loads all batch files from `spike/runs/phase1/{project}/batches/`
- Populates spec store at `spike/runs/phase1/{project}/store/`
- Adds placeholder digests ("pending") for specs
- Logs all operations to event log

### Option 2: Use upsert-candidates.ts

```bash
# Upsert a single candidate
npx tsx packages/core/src/store/upsert-candidates.ts \
  --store spike/runs/phase1/sed/store \
  --source spike/targets/sed \
  --candidate candidate.json
```

**Options:**
- `--store`: Path to spec store root
- `--source`: Path to source code root
- `--candidate`: Path to candidate JSON file

### Verify Population

```bash
# Check store contents
ls spike/runs/phase1/sed/store/specs/

# View event log
tail -10 spike/runs/phase1/sed/store/specs/_meta/events.jsonl

# Count specs
find spike/runs/phase1/sed/store/specs -name "*.md" | wc -l
```

## Running Review Sessions

### Option 1: Automated Review Session

```bash
# Run review session on sed (batch size 50)
node --import tsx spike/scripts/run-review-session.ts sed 50

# Run review session on cJSON
node --import tsx spike/scripts/run-review-session.ts cjson 30
```

**What it does:**
- Fetches specs with status "under_review"
- Applies review criteria (confidence, body length)
- Updates spec status based on decisions
- Saves session report to store
- Logs all decisions to event log

**Review Criteria:**
- **Confirm:** confidence ≥ 0.8 AND body ≥ 10 chars
- **Defer:** All other specs (conservative)

### Option 2: Manual Review with MCP Tools

Use MCP tools for human-in-the-loop review:

```typescript
// 1. Get review queue
wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],
  limit: 10
})

// 2. Review each spec and submit decision
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: "compile.compile-string",
  decision: "confirm",
  reviewer: "reviewer@example.com",
  note: "Citations verified, logic correct"
})
```

### Review Session Reports

After running a session, find the report:

```bash
# Latest session report
ls -lt spike/runs/phase1/sed/store/specs/_meta/review-session-*.json | head -1

# View report
cat spike/runs/phase1/sed/store/specs/_meta/review-session-*.json | jq '.decisions[0:5]'
```

**Report contains:**
- Session ID and metadata
- List of all decisions
- Timestamps and reviewer attribution
- Confidence scores and notes

## Using MCP Tools

### Available Review Tools

#### wg_review_queue

Fetch specs for review with optional filters and sampling.

**Parameters:**
- `root` (required): Spec store root path
- `status` (optional): Array of statuses to filter by (default: ["under_review"])
- `limit` (optional): Max specs to return
- `sample` (optional): Sample size (count) for spot-checks

**Returns:** `{ count, specs: [{ id, title, status, confidence }] }`

**Example:**
```typescript
wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],
  limit: 20,
  sample: 10
})
```

#### wg_review_submit

Submit a review decision and update spec state.

- `confirm` transitions the spec to `confirmed` (gated: every cited source must
  exist on disk with a matching digest, otherwise the transition is rejected).
- `reject` transitions the spec to `unknown` (the rework pool) and requires a
  note with the reason.

**Parameters:**
- `root` (required): Spec store root path
- `specId` (required): Spec ID
- `decision` (required): "confirm" or "reject"
- `reviewer` (optional): Reviewer identifier (default: "agent")
- `note` (optional): Review notes (required when rejecting)

**Example:**
```typescript
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: "compile.compile-string",
  decision: "confirm",
  reviewer: "reviewer@example.com",
  note: "Verified against sed-4.9 source code"
})
```

### Other Useful Tools

#### wg_coverage

Check spec coverage for a module.

```typescript
wg_coverage({
  root: "spike/runs/phase1/sed/store",
  module: "compile.c"
})
```

#### wg_check_drift

Detect drift between specs and source code. The store already knows its source
root (recorded when the store was created); pass `factsPath` only if your
facts live somewhere other than the store default.

```typescript
wg_check_drift({
  root: "spike/runs/phase1/sed/store"
})
```

## Detecting Drift

### Run Drift Check

```bash
# Using CLI script
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json

# Using MCP tool
wg_check_drift({
  root: "spike/runs/phase1/sed/store"
})
```

### Understanding Drift Results

**Output format:**
```json
{
  "clean": 82,
  "drift": [
    {
      "specId": "compile.compile-string",
      "path": "sed/compile.c",
      "kind": "changed",
      "oldRange": [235, 240],
      "newDigest": "sha256:abc123...",
      "oldDigest": "sha256:def456..."
    }
  ],
  "unverifiableIds": []
}
```

**Fields:**
- `clean`: Number of specs with no drift
- `drift`: Array of specs with detected drift
- `unverifiableIds`: Specs with missing/invalid IDs

**Drift kinds:**
- `changed`: Source code digest changed
- `missing`: Source file or line range not found
- `pending`: Placeholder digest (needs real digest)

### Fix Drift

When drift is detected:

1. **Review the changed code:**
   ```bash
   # View the affected source code
   sed -n '235,240p' spike/targets/sed/compile.c
   ```

2. **Update the spec if needed:**
   - Review the spec content
   - Update citations if line numbers changed
   - Recalculate digests

3. **Re-run drift check:**
   ```bash
   npx tsx packages/core/scripts/wg-check-drift.ts \
     spike/runs/phase1/sed/store \
     spike/targets/sed \
     spike/runs/phase1/sed/facts/facts.json
   ```

## Best Practices

### Review Workflow

1. **Start with small batches:**
   ```bash
   # Review 10 specs first
   node --import tsx spike/scripts/run-review-session.ts sed 10
   ```

2. **Use sampling for large stores:**
   ```typescript
   wg_review_queue({
     root: "spike/runs/phase1/sed/store",
     sample: 10  // spot-check 10 specs
   })
   ```

3. **Document your reviews:**
   - Add notes to each decision
   - Reference source code lines
   - Note any concerns or issues

4. **Verify citations:**
   - Check that cited line numbers are correct
   - Verify source code hasn't changed
   - Update specs if code was refactored

5. **Regular drift checks:**
   ```bash
   # Run drift check weekly or after code changes
   npx tsx packages/core/scripts/wg-check-drift.ts \
     spike/runs/phase1/sed/store \
     spike/targets/sed \
     spike/runs/phase1/sed/facts/facts.json
   ```

### Spec Quality

**Good specs have:**
- ✅ Valid citations with correct line ranges
- ✅ Clear, concise description
- ✅ Confidence ≥ 0.8
- ✅ Body length ≥ 50 characters
- ✅ Related specs linked

**Bad specs have:**
- ❌ Missing or invalid citations
- ❌ Vague or incomplete description
- ❌ Confidence < 0.5
- ❌ Body length < 10 characters
- ❌ Orphaned (no related specs)

### Performance Tips

- **Batch size:** 20-50 specs per session is optimal
- **Sampling:** Use `sample: 20` (a count, not a ratio) for large stores
- **Drift checks:** Run after code changes, not continuously
- **Event logs:** Archive old logs to keep store fast

## Troubleshooting

### Common Issues

#### "Cannot find module" errors

**Problem:** Scripts can't find core modules.

**Solution:**
```bash
# Build all packages first
pnpm install
pnpm -r build
```

#### "Store not found" errors

**Problem:** Spec store doesn't exist or path is wrong.

**Solution:**
```bash
# Check store exists
ls spike/runs/phase1/sed/store/

# Populate store if missing
node --import tsx spike/scripts/populate-store.ts sed
```

#### "Transition rejected" errors

**Problem:** A spec can only be transitioned to `confirmed` if it has at least
one cited source and every cited digest matches the file on disk.

**Solution:**
- Fix stale citations/digests first (run the drift check, then update the spec)
- Leave specs that need more work in the review queue
- Rejecting is always allowed: the spec moves to `unknown` (the rework pool),
  and a note with the reason is required

#### "Digest mismatch" errors

**Problem:** Spec digest doesn't match source code.

**Solution:**
```bash
# Run drift check to identify affected specs
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json

# Review and update affected specs
```

### Getting Help

- **Check logs:** `spike/runs/phase1/{project}/store/specs/_meta/events.jsonl`
- **View reports:** `spike/runs/phase1/{project}/store/specs/_meta/review-session-*.json`
- **Read docs:** `docs/` directory
- **Run tests:** `pnpm -r test`

## Examples

### Example 1: Review 10 Specs

```bash
# Run review session
node --import tsx spike/scripts/run-review-session.ts sed 10

# Check results
cat spike/runs/phase1/sed/store/specs/_meta/review-session-*.json | jq '.decisions'
```

### Example 2: Manual Review with MCP

```typescript
// Get queue
const queue = wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  limit: 5
})

// Review first spec (queue returns id/title/status/confidence only)
const spec = queue.specs[0]
const detail = wg_spec_get({ id: spec.id })
console.log(`Reviewing: ${spec.title}`)
console.log(`Confidence: ${spec.confidence}`)
console.log(`Sources: ${detail.sources.length}`)

// Submit decision (leave low-confidence specs in the queue)
if (spec.confidence >= 0.8) {
  wg_review_submit({
    root: "spike/runs/phase1/sed/store",
    specId: spec.id,
    decision: "confirm",
    reviewer: "reviewer@example.com",
    note: `Auto-reviewed: confidence ${spec.confidence}`
  })
}
```

### Example 3: Check Coverage

```typescript
// Check coverage for compile.c
const coverage = wg_coverage({
  root: "spike/runs/phase1/sed/store",
  module: "compile.c"
})

console.log(`Total functions: ${coverage.denominator}`)
console.log(`Covered: ${coverage.covered}`)
console.log(`Coverage: ${coverage.covered}/${coverage.denominator}`)
```

### Example 4: Detect and Fix Drift

```bash
# 1. Run drift check
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json > drift-report.json

# 2. Review drift report
cat drift-report.json | jq '.drift[0]'

# 3. Check affected source code
sed -n '235,240p' spike/targets/sed/compile.c

# 4. Update spec if needed
# (Edit spec file in store/specs/requirements/)

# 5. Re-run drift check
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json
```

## Conclusion

The wagui review system is production-ready and supports:
- Automated review sessions
- Manual review with MCP tools
- Drift detection and remediation
- Complete audit trails

For more information:
- **Phase 2 Report:** `spike/REPORT-phase2.md`
- **Project Summary:** `PROJECT-SUMMARY.md`
- **API Reference:** `docs/phase2-review-prompt.md`

---

**Document Version:** 1.0  
**Last Updated:** 2026-12-09  
**Maintainer:** pi (AI agent)