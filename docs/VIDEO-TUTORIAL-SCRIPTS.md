# Wagui Review System: Video Tutorial Scripts

**Scripts for Recording Demos and Tutorials**

## Table of Contents

1. [Introduction Tutorial (5 minutes)](#1-introduction-tutorial)
2. [Store Population Tutorial (8 minutes)](#2-store-population-tutorial)
3. [Review Session Tutorial (10 minutes)](#3-review-session-tutorial)
4. [Drift Detection Tutorial (7 minutes)](#4-drift-detection-tutorial)
5. [MCP Tools Tutorial (12 minutes)](#5-mcp-tools-tutorial)

---

## 1. Introduction Tutorial

**Duration:** 5 minutes  
**Audience:** New users  
**Goal:** Introduce the wagui review system and its capabilities

### Script

**[00:00 - 00:30] Welcome**
```
Hi! Welcome to the wagui review system tutorial.

In this series, you'll learn how to use wagui to manage code specifications,
conduct reviews, and detect drift between specs and source code.

Let's start with an overview of what wagui can do.
```

**[00:30 - 01:30] What is Wagui?**
```
Wagui is a specification management system that helps you:

1. Extract code specifications from source code
2. Store specs with citations and audit trails
3. Conduct collaborative reviews
4. Detect when code changes affect specs
5. Maintain spec-code alignment over time

The system supports multiple programming languages including C, C++, Rust,
Python, Go, Java, JavaScript, TypeScript, PHP, Ruby, and Bash.
```

**[01:30 - 02:30] Architecture Overview**
```
[Show diagram or screen share repository structure]

Wagui has several key components:

1. Spec Store: SQLite index + Markdown storage
2. Verification System: Citation checking and digest calculation
3. Review System: Automated and manual review workflows
4. Drift Detection: Identify when code changes affect specs
5. MCP Tools: 16 tools for AI agent integration

The system uses SHA256 digests to track code changes and ensure specs
stay in sync with the source code.
```

**[02:30 - 03:30] Use Cases**
```
Wagui is useful for:

1. Large codebases with many modules
2. Teams that need to review code changes
3. Projects that require spec-code alignment
4. Continuous integration and drift detection
5. Knowledge management and documentation

For example, we've successfully processed:
- GNU sed: 203 specs, 100% citation verification
- cJSON: 133 specs, 100% citation verification
```

**[03:30 - 04:30] What You'll Learn**
```
In this tutorial series, you'll learn:

1. How to populate the spec store
2. How to run review sessions
3. How to use MCP tools for manual review
4. How to detect and fix drift
5. Best practices and troubleshooting

Each tutorial includes hands-on examples you can follow along with.
```

**[04:30 - 05:00] Next Steps**
```
Ready to get started? Let's begin with the Store Population tutorial,
where you'll learn how to load specs from batch files into the store.

See you in the next tutorial!
```

### Visual Aids Needed

- Repository structure diagram
- Architecture overview diagram
- Screenshots of spec store directory structure
- Example spec file showing citations

---

## 2. Store Population Tutorial

**Duration:** 8 minutes  
**Audience:** New users  
**Goal:** Teach users how to populate the spec store

### Script

**[00:00 - 00:30] Introduction**
```
Welcome to the Store Population tutorial.

In this tutorial, you'll learn how to populate the wagui spec store
with code specifications from batch files.
```

**[00:30 - 01:00] Prerequisites**
```
Before we start, make sure you have:

1. Node.js 22+ installed
2. The wagui repository cloned
3. Dependencies installed: pnpm install && pnpm -r build

Let's verify your setup.
```

**[01:00 - 01:30] Verify Setup**
```bash
# Open terminal and run:
cd /path/to/wagui
pnpm -r build

# Should complete without errors
```

**[01:30 - 02:30] Understanding Batch Files**
```
[Show directory structure]

Batch files are JSON files containing spec candidates.
They're located in: spike/runs/phase1/<project>/batches/

For example, sed has 11 batch files:
- compile-a.json, compile-b.json, compile-c.json
- debug.json, execute-a.json, execute-b.json, execute-c.json
- includes.json, mbcs-regexp.json, sed.json, utils.json

Each batch file contains multiple spec candidates with citations.
```

**[02:30 - 03:30] Populate the Store**
```bash
# Let's populate the sed store
node --import tsx spike/scripts/populate-store.ts sed

# Watch the output:
# - Loading batches from spike/runs/phase1/sed/batches/
# - Populating store at spike/runs/phase1/sed/store/
# - Adding specs with placeholder digests
# - Logging events to events.jsonl
```

**[03:30 - 04:30] Verify Population**
```bash
# Check that the store was created
ls spike/runs/phase1/sed/store/

# Should show:
# - specs/
# - index.db

# Count the specs
find spike/runs/phase1/sed/store/specs -name "*.md" | wc -l

# Should show: 203
```

**[04:30 - 05:30] Explore the Store**
```bash
# View spec directory structure
ls spike/runs/phase1/sed/store/specs/

# Should show:
# - requirements/
# - design/
# - impl/
# - tests/
# - _meta/

# View a sample spec
cat spike/runs/phase1/sed/store/specs/requirements/compile.compile-string.md

# Note the frontmatter with:
# - id, type, status
# - confidence, digest
# - sources with citations
# - edges for relationships
```

**[05:30 - 06:30] Check Event Log**
```bash
# View the event log
tail -10 spike/runs/phase1/sed/store/specs/_meta/events.jsonl

# Each line is a JSON event with:
# - at: timestamp
# - specId: spec identifier
# - action: create, update, delete
# - by: who made the change
# - from, to: status transitions
```

**[06:30 - 07:30] Populate Another Project**
```bash
# Let's also populate cJSON
node --import tsx spike/scripts/populate-store.ts cjson

# Verify
find spike/runs/phase1/cjson/store/specs -name "*.md" | wc -l

# Should show: 133
```

**[07:30 - 08:00] Summary**
```
Great job! You've learned how to:

1. Verify your setup
2. Understand batch files
3. Populate the spec store
4. Verify population success
5. Explore the store structure
6. Check the event log

Next, let's learn how to run review sessions on these specs.
See you in the next tutorial!
```

### Visual Aids Needed

- Terminal showing population script output
- Directory structure screenshots
- Sample spec file with highlighted sections
- Event log example

---

## 3. Review Session Tutorial

**Duration:** 10 minutes  
**Audience:** New users  
**Goal:** Teach users how to conduct review sessions

### Script

**[00:00 - 00:30] Introduction**
```
Welcome to the Review Session tutorial.

In this tutorial, you'll learn how to conduct automated and manual
review sessions on code specifications.
```

**[00:30 - 01:00] Review System Overview**
```
The review system allows you to:

1. Fetch specs that need review
2. Apply review criteria (confidence, body length)
3. Make decisions: confirm, reject, or defer
4. Log all decisions with audit trails
5. Generate session reports

You can run automated reviews or manual reviews with MCP tools.
```

**[01:00 - 02:00] Automated Review Session**
```bash
# Let's run an automated review session on sed
node --import tsx spike/scripts/run-review-session.ts sed 50

# Watch the output:
# - Running review session for sed...
# - Specs under review: 203
# - Reviewing batch of 50 specs...
# - For each spec: Reviewing, decision, confidence
# - Summary: Confirmed, Rejected, Deferred counts
```

**[02:00 - 03:00] Understand Review Criteria**
```
The automated review uses these criteria:

CONFIRM if:
- Spec has valid sources (citations)
- Body length >= 10 characters
- Confidence >= 0.8

DEFER if:
- Any of the above conditions not met

Note: REJECT is not used in automated sessions to avoid
state machine transition errors.
```

**[03:00 - 04:00] View Session Report**
```bash
# Find the latest session report
ls -lt spike/runs/phase1/sed/store/specs/_meta/review-session-*.json | head -1

# View the report
cat <report-file> | jq '.decisions[0:5]'

# Note the structure:
# - sessionId, reviewer, timestamps
# - Array of decisions with:
#   - specId, decision, confidence
#   - note, timestamp
```

**[04:00 - 05:00] Check Event Log**
```bash
# View recent events
tail -20 spike/runs/phase1/sed/store/specs/_meta/events.jsonl

# Look for review events:
# - action: "update" or "transition"
# - from: "under_review"
# - to: "confirmed" (if confirmed)
# - note: review decision and reasoning
```

**[05:00 - 06:30] Manual Review with MCP Tools**
```typescript
// Now let's do a manual review using MCP tools

// Step 1: Get review queue
wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],
  limit: 5
})

// This returns { count, specs } where each spec has:
// - id, title, status
// - confidence
```

**[06:30 - 08:00] Review a Spec**
```typescript
// Step 2: Review the first spec (fetch its node for sources)
const spec = queue.specs[0]
const detail = wg_spec_get({ id: spec.id })

console.log(`Reviewing: ${spec.title}`)
console.log(`Confidence: ${spec.confidence}`)
console.log(`Sources: ${detail.sources.length}`)

// Check citations
// - Are line numbers correct?
// - Does the code match the spec?
// - Are there any issues?
```

**[08:00 - 09:00] Submit Decision**
```typescript
// Step 3: Submit your decision
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: spec.id,
  decision: "confirm",  // or "reject"
  reviewer: "reviewer@example.com",
  note: "Citations verified, logic correct, confidence high"
})

// This will:
// - Update spec status to "confirmed"
// - Add review entry to spec
// - Log event to event log
```

**[09:00 - 10:00] Summary**
```
Excellent! You've learned how to:

1. Run automated review sessions
2. Understand review criteria
3. View session reports
4. Check event logs
5. Do manual reviews with MCP tools
6. Submit review decisions

In the next tutorial, you'll learn about drift detection
and how to keep specs in sync with code changes.

See you there!
```

### Visual Aids Needed

- Terminal showing review session output
- Session report JSON structure
- MCP tool examples with output
- Spec file before/after review

---

## 4. Drift Detection Tutorial

**Duration:** 7 minutes  
**Audience:** New users  
**Goal:** Teach users how to detect and fix drift

### Script

**[00:00 - 00:30] Introduction**
```
Welcome to the Drift Detection tutorial.

In this tutorial, you'll learn how to detect when code changes
affect your specifications and how to fix the drift.
```

**[00:30 - 01:00] What is Drift?**
```
Drift occurs when:

1. Source code changes but specs aren't updated
2. Specs cite code that no longer exists
3. Line numbers shift due to refactoring
4. Functions are renamed or moved

Drift detection helps you maintain spec-code alignment
by identifying these issues automatically.
```

**[01:00 - 02:00] Run Drift Check**
```bash
# Let's run a drift check on sed
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json

# Watch the output:
# - JSON with clean, drift, unverifiableIds
# - clean: 82 (specs with no drift)
# - drift: 121 (specs with drift detected)
```

**[02:00 - 03:00] Understand Drift Results**
```
[Show drift result structure]

Each drift entry has:
- specId: which spec is affected
- path: source file path
- kind: "changed", "missing", or "pending"
- oldRange: line numbers in spec
- newDigest: actual SHA256 of source code
- oldDigest: digest stored in spec

In our case, oldDigest is "pending" (placeholder),
so all specs show as drift.
```

**[03:00 - 04:00] Investigate Drift**
```bash
# Let's investigate one drift entry
# From the output: compile.add-then-next, lines 235-240

# View the source code
sed -n '235,240p' spike/targets/sed/compile.c

# Compare with what the spec says
# Does the code match? Are line numbers correct?
```

**[04:00 - 05:00] Fix Drift**
```bash
# If the code changed, you need to:

# 1. Update the spec citations
# Edit: spike/runs/phase1/sed/store/specs/requirements/compile.add-then-next.md

# 2. Update line numbers in sources section
# sources:
#   - path: sed/compile.c
#     startLine: 235  # Update if changed
#     endLine: 240    # Update if changed

# 3. Recalculate digest (or let the system do it)
```

**[05:00 - 06:00] Verify Fix**
```bash
# Re-run drift check
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json

# Check if the spec is now clean
# Should show fewer drift entries
```

**[06:00 - 07:00] Best Practices**
```
For effective drift management:

1. Run drift checks after code changes
2. Review drift reports regularly
3. Update specs when code is refactored
4. Use version control for specs
5. Integrate drift checks into CI/CD

This keeps your specs in sync with the codebase.
```

**[07:00 - 07:00] Summary**
```
Great! You've learned how to:

1. Understand what drift is
2. Run drift checks
3. Interpret drift results
4. Investigate and fix drift
5. Verify fixes
6. Follow best practices

In the next tutorial, you'll learn about MCP tools
for advanced spec management.

See you there!
```

### Visual Aids Needed

- Drift check output example
- Drift result structure diagram
- Source code comparison screenshots
- Spec file edit examples

---

## 5. MCP Tools Tutorial

**Duration:** 12 minutes  
**Audience:** Intermediate users  
**Goal:** Teach users how to use MCP tools for spec management

### Script

**[00:00 - 00:30] Introduction**
```
Welcome to the MCP Tools tutorial.

In this tutorial, you'll learn how to use the 16 MCP tools
for advanced spec management and automation.
```

**[00:30 - 01:00] MCP Tools Overview**
```
MCP (Model Context Protocol) tools allow AI agents to interact
with the spec store programmatically.

We have 16 tools in 4 categories:

1. Store & Spec Tools: wg_store_open, wg_spec_get, wg_spec_query, wg_spec_search,
   wg_spec_upsert, wg_spec_transition, wg_spec_link, wg_spec_note
2. Review Tools: wg_review_queue, wg_review_submit
3. Verification Tools: wg_coverage, wg_check_drift, wg_verify_citations
4. Fact & Export Tools: wg_scan, wg_reverse_report, wg_export_dossier
```

**[01:00 - 02:00] Review Tools**
```typescript
// wg_review_queue: Fetch specs for review
wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],  // optional; defaults to ["under_review"]
  limit: 20,                 // optional cap
  sample: 10                 // optional sample size for spot-checks
})

// Returns { count, specs: [{ id, title, status, confidence }] }
```

**[02:00 - 03:00] Review Submission**
```typescript
// wg_review_submit: Submit review decision
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: "compile.compile-string",
  decision: "confirm",  // "confirm" | "reject"
  reviewer: "reviewer@example.com",
  note: "Verified against source code, all citations correct"
})

// Updates spec status and logs event
```

**[03:00 - 04:00] Coverage Tool**
```typescript
// wg_coverage: Check spec coverage for a module
wg_coverage({
  root: "spike/runs/phase1/sed/store",
  module: "compile.c"
})

// Returns:
// - denominator: total functions/macros in scope
// - covered: number cited by specs
// - gaps: list of uncovered items
// - byModule: per-module covered/total counts
```

**[04:00 - 05:00] Drift Check Tool**
```typescript
// wg_check_drift: Detect drift (the store knows its own source root)
wg_check_drift({
  root: "spike/runs/phase1/sed/store"
})

// Returns drift report with:
// - clean: count of clean specs
// - drift: array of drifted specs
// - unverifiableIds: specs with issues
```

**[05:00 - 06:00] Verification Tool**
```typescript
// wg_verify_citations: Verify all citations
wg_verify_citations({
  root: "spike/runs/phase1/sed/store"
})

// Returns verification report:
// - verdicts: per-spec verification results
// - passRate: { passed, total, rate }
```

**[06:00 - 07:00] Store & Spec Tools**
```typescript
// wg_store_open: Open (or reuse) a store; makes it current for the spec tools
wg_store_open({
  root: "spike/runs/phase1/sed/store",
  sourceRoot: "spike/targets/sed"  // optional on reopen
})

// wg_spec_query: Query specs by status/type/nature
wg_spec_query({
  type: ["requirement"],   // optional
  status: ["confirmed"]    // optional
})

// wg_spec_get: Get spec by ID (after wg_store_open)
wg_spec_get({
  id: "compile.compile-string"
})

// wg_spec_upsert: Create or update spec
wg_spec_upsert({
  node: { /* spec node object */ },
  body: "optional markdown body",
  by: "reviewer@example.com"
})
```

**[07:00 - 08:00] Fact & Export Tools**
```typescript
// wg_scan: Scan a repository for facts and write facts/facts.json
wg_scan({
  root: "spike/targets/sed",
  incremental: true
})
// tree-sitter by default; pass command/args to use an external extractor

// wg_reverse_report: Spec counts + citation pass rate
wg_reverse_report({
  root: "spike/runs/phase1/sed/store"
})

// wg_export_dossier: Render store as markdown + HTML dossier
wg_export_dossier({
  storeRoot: "spike/runs/phase1/sed/store",
  outDir: "spike/runs/phase1/sed/dossier",
  format: "both"  // "md" | "html" | "both"
})
```

**[08:00 - 09:00] Real-World Example**
```typescript
// Let's build a complete workflow

// 1. Check coverage
const coverage = wg_coverage({
  root: "spike/runs/phase1/sed/store",
  module: "compile.c"
})
console.log(`Coverage: ${coverage.covered}/${coverage.denominator}`)

// 2. Get review queue
const queue = wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  limit: 10
})

// 3. Review and submit decisions
for (const spec of queue.specs) {
  if (spec.confidence < 0.8) continue;  // leave low-confidence specs in the queue
  wg_review_submit({
    root: "spike/runs/phase1/sed/store",
    specId: spec.id,
    decision: "confirm",
    reviewer: "automated-reviewer",
    note: `Auto-reviewed: confidence ${spec.confidence}`
  })
}

// 4. Check for drift (the store knows its own source root)
const drift = wg_check_drift({
  root: "spike/runs/phase1/sed/store"
})
console.log(`Drift: ${drift.drift.length} specs`)
```

**[09:00 - 10:00] Automation Scripts**
```typescript
// You can build automation scripts using these tools

// Example: Weekly drift check
async function weeklyDriftCheck() {
  const drift = await wg_check_drift({
    root: "spike/runs/phase1/sed/store"
  })
  
  if (drift.drift.length > 0) {
    // Notify team
    sendAlert(`Found ${drift.drift.length} specs with drift`)
  }
}

// Example: Coverage report
async function generateCoverageReport() {
  const coverage = await wg_coverage({
    root: "spike/runs/phase1/sed/store",
    module: "compile.c"
  })
  
  // Generate report
  writeFileSync("coverage-report.md", formatReport(coverage))
}
```

**[10:00 - 11:00] Best Practices**
```
When using MCP tools:

1. Always specify the root path correctly
2. Use sampling for large stores (sample: 20)
3. Add notes to review decisions
4. Verify citations before confirming
5. Run drift checks regularly
6. Monitor coverage metrics
7. Automate repetitive tasks

These tools enable powerful automation workflows.
```

**[11:00 - 12:00] Summary**
```
Congratulations! You've completed the MCP Tools tutorial.

You've learned:
1. All 16 MCP tools and their purposes
2. How to use review tools
3. How to check coverage and drift
4. How to verify citations
5. How to manage specs programmatically
6. How to build automation workflows

You're now ready to use wagui for production spec management!

Thank you for watching, and happy spec managing!
```

### Visual Aids Needed

- MCP tools list with icons
- Code examples with syntax highlighting
- Workflow diagrams
- Output examples for each tool

---

## Production Tips for Recording

### Equipment
- Microphone: Quality USB mic (e.g., Blue Yeti)
- Screen recording: OBS Studio or similar
- Terminal: Large font, high contrast theme
- Editor: VS Code with large font

### Recording Settings
- Resolution: 1920x1080 or higher
- Frame rate: 30fps minimum
- Audio: 44.1kHz, 16-bit
- Format: MP4 or WebM

### Script Delivery
- Speak clearly and at moderate pace
- Pause between sections
- Emphasize key commands
- Show, don't just tell

### Post-Production
- Add captions/subtitles
- Highlight key commands
- Add chapter markers
- Include resource links in description

---

**Version:** 1.0  
**Last Updated:** 2026-12-09  
**Total Tutorial Time:** ~42 minutes (all 5 tutorials)