# Wagui Review System: Quick Reference Card

**One-Page Cheat Sheet for Common Tasks**

## 🚀 Quick Start

```bash
# 1. Build the project
pnpm install && pnpm -r build

# 2. Populate spec store
node --import tsx spike/scripts/populate-store.ts sed

# 3. Run review session
node --import tsx spike/scripts/run-review-session.ts sed 50

# 4. Check for drift
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json
```

## 📦 Store Operations

### Populate Store
```bash
# From batch files
node --import tsx spike/scripts/populate-store.ts <project>

# Verify
ls spike/runs/phase1/<project>/store/specs/
find spike/runs/phase1/<project>/store/specs -name "*.md" | wc -l
```

### Check Store Status
```bash
# View event log
tail -10 spike/runs/phase1/<project>/store/specs/_meta/events.jsonl

# Count specs by status
grep -r "status:" spike/runs/phase1/<project>/store/specs/ | cut -d: -f3 | sort | uniq -c
```

## 🔍 Review Operations

### Automated Review Session
```bash
# Run session (batch size)
node --import tsx spike/scripts/run-review-session.ts <project> <batch-size>

# View latest report
ls -lt spike/runs/phase1/<project>/store/specs/_meta/review-session-*.json | head -1
cat <report-file> | jq '.decisions[0:5]'
```

### Manual Review with MCP Tools
```typescript
// Get review queue
wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],
  limit: 10
})

// Submit decision
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: "compile.compile-string",
  decision: "confirm",  // "confirm" | "reject"
  reviewer: "reviewer@example.com",
  note: "Citations verified"
})
```

## 🔄 Drift Detection

### Run Drift Check
```bash
# CLI
npx tsx packages/core/scripts/wg-check-drift.ts \
  <store-root> <source-root> <facts-path>

# Example
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json
```

### Interpret Results
```json
{
  "clean": 82,           // Specs with no drift
  "drift": [...],        // Specs with drift
  "unverifiableIds": []  // Specs with missing IDs
}
```

### Fix Drift
```bash
# 1. View affected source code
sed -n '<start>,<end>p' <source-file>

# 2. Update spec if needed
# Edit: spike/runs/phase1/<project>/store/specs/<type>/<spec-id>.md

# 3. Re-run drift check
npx tsx packages/core/scripts/wg-check-drift.ts ...
```

## 🛠️ MCP Tools Reference

### Review Tools
| Tool | Purpose | Key Params |
|------|---------|------------|
| `wg_review_queue` | Fetch specs for review | root, status, limit, sample |
| `wg_review_submit` | Submit review decision | root, specId, decision, reviewer, note |

### Verification Tools
| Tool | Purpose | Key Params |
|------|---------|------------|
| `wg_coverage` | Check spec coverage | root, module, kind, factsPath |
| `wg_check_drift` | Detect code-spec drift | root, factsPath |
| `wg_verify_citations` | Verify spec citations | root, sample, ids |

### Store & Spec Tools
| Tool | Purpose | Key Params |
|------|---------|------------|
| `wg_store_open` | Open/reuse a SpecStore | root, sourceRoot |
| `wg_spec_get` | Get spec by ID | id |
| `wg_spec_query` | Query specs by status/type/nature | status, type, nature, missingEvidence |
| `wg_spec_search` | Full-text search over specs | query, limit |
| `wg_spec_upsert` | Create/update spec node | node, body, by, note |
| `wg_spec_transition` | Transition spec state | id, to, by, note |
| `wg_spec_link` | Add/remove typed edge | id, edge, type, to, remove |
| `wg_spec_note` | Append review note | id, by, note |

### Fact & Export Tools
| Tool | Purpose | Key Params |
|------|---------|------------|
| `wg_scan` | Scan repo for facts | root, incremental, outPath, name, languages, command, args |
| `wg_reverse_report` | Spec counts + citation pass rate | root |
| `wg_export_dossier` | Export markdown + HTML dossier | storeRoot, outDir, format, generatedAt |

## 📊 Common Commands

### Count Specs
```bash
# Total specs
find spike/runs/phase1/sed/store/specs -name "*.md" | wc -l

# By status
grep -r "status: confirmed" spike/runs/phase1/sed/store/specs/ | wc -l
grep -r "status: under_review" spike/runs/phase1/sed/store/specs/ | wc -l
```

### View Spec
```bash
# View specific spec
cat spike/runs/phase1/sed/store/specs/requirements/compile.compile-string.md

# View spec metadata
head -20 spike/runs/phase1/sed/store/specs/requirements/compile.compile-string.md
```

### Check Citations
```bash
# Verify all citations
npx tsx packages/core/src/verify/verify-store.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed
```

### Run Tests
```bash
# All tests
pnpm -r test

# Core package only
cd packages/core && pnpm test

# MCP package only
cd packages/mcp && pnpm test
```

## 🐛 Troubleshooting

| Problem | Solution |
|---------|----------|
| "Cannot find module" | `pnpm install && pnpm -r build` |
| "Store not found" | Run `populate-store.ts` first |
| "Transition rejected" | A spec can only be confirmed if every cited source is verified — fix stale citations first |
| "Digest mismatch" | Run drift check and update specs |
| "Tests failing" | Check Node.js version (need 22+) |

## 📁 Directory Structure

```
spike/runs/phase1/<project>/
├── batches/           # Batch files (JSON)
│   ├── compile-a.json
│   ├── compile-b.json
│   └── ...
├── store/             # Spec store
│   ├── specs/
│   │   ├── requirements/
│   │   ├── design/
│   │   ├── impl/
│   │   ├── tests/
│   │   └── _meta/
│   │       ├── events.jsonl
│   │       └── review-session-*.json
│   └── index.db       # SQLite index
└── facts/             # Extracted facts
    └── facts.json
```

## 🎯 Best Practices

### Review Sessions
- ✅ Start with small batches (10-20 specs)
- ✅ Use sampling for large stores (sample: 20)
- ✅ Document your reviews with notes
- ✅ Verify citations before confirming

### Spec Quality
- ✅ Confidence ≥ 0.8 for auto-confirm
- ✅ Body length ≥ 50 characters
- ✅ Valid citations with correct line ranges
- ✅ Related specs linked

### Performance
- ✅ Batch size: 20-50 specs optimal
- ✅ Archive old event logs
- ✅ Run drift checks after code changes
- ✅ Use sampling for exploratory reviews

## 📚 Documentation

- **Usage Guide:** `docs/REVIEW-SYSTEM-USAGE.md`
- **Project Summary:** `PROJECT-SUMMARY.md`
- **Phase 1 Report:** `spike/REPORT-phase1.md`
- **Phase 2 Report:** `spike/REPORT-phase2.md`
- **Review Prompt:** `docs/phase2-review-prompt.md`

## 🔗 Quick Links

- **Repository:** `/mnt/md0/raid0_home/sensei/works/wagui`
- **Source Code:** `spike/targets/sed/`, `spike/targets/cjson/`
- **Spec Stores:** `spike/runs/phase1/sed/store/`, `spike/runs/phase1/cjson/store/`
- **Scripts:** `spike/scripts/`
- **Docs:** `docs/`

---

**Version:** 1.0  
**Last Updated:** 2026-12-09  
**Print this page for quick reference!**