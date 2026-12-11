# wagui: Specs That Stay True to the Code

An AI-assisted spec-driven development toolkit: extract living, citation-verified specs from existing code, drive implementation from them, and catch drift the moment code and specs diverge.

## 🍚 About the Name

*wagui* is a popular rice-based food in Taiwan. It gets its name from the fact that the finished dish is served in a bowl. It comes in two varieties, sweet and savory: sweet wagui is made by gelatinizing rice batter, mixing in sugar, and steaming it, while savory wagui is made by steaming gelatinized rice batter once, spreading toppings over it, and steaming it again, then served with thick soy sauce or sweet chili sauce.

![wagui](wagui.png)

Tastes differ from region to region, and preparations and flavors vary noticeably. Some regions season the rice batter with sauce, giving the finished cake a dark brown color, while others keep it white. Some regions also serve wagui with dried radish.

## 🎯 Overview

wagui helps you:
- **Extract** code specifications from source code using tree-sitter
- **Store** specs with citations, digests, and audit trails
- **Review** specs through automated or manual workflows
- **Detect drift** when code changes affect specifications
- **Maintain alignment** between specs and source code over time

## ✨ Key Features

- ✅ **Multi-language support:** 13 languages (C, C++, Rust, Python, Go, Java, JavaScript, TypeScript, PHP, Ruby, Bash, Verilog/SystemVerilog, Perl)
- ✅ **Spec store:** SQLite index + Markdown storage for human readability
- ✅ **Citation verification:** 100% verification with SHA256 digests
- ✅ **Review system:** Automated and manual review workflows
- ✅ **Drift detection:** Identify when code changes affect specs
- ✅ **Event logging:** Complete JSONL audit trails
- ✅ **MCP tools:** 16 tools for AI agent integration
- ✅ **Batch processing:** Efficient handling of large spec stores

## 📊 Project Statistics

- **Specs created:** 336 (203 GNU sed + 133 cJSON)
- **Citations verified:** 397/397 (100%)
- **Languages supported:** 13
- **MCP tools:** 16
- **Tests:** 436 passing (core 159, mcp 23, sed implementation 254)
- **Documentation:** 12+ comprehensive documents

## 🚀 Quick Start

### Prerequisites

- Node.js 22+ and pnpm installed
- Git for version control

### Installation

```bash
# Clone the repository
git clone https://github.com/Nowng/wagui.git
cd wagui

# Install dependencies
pnpm install

# Build all packages
pnpm -r build
```

### Install into pi

The repo doubles as a pi package: one `pi install` gives you the `wg-*` skills **and** the wagui MCP server (16 `wg_*` tools, registered by `extensions/wagui/index.ts`). Build first — the extension registers `packages/mcp/dist/index.js` — then install from the repository root:

```bash
pnpm install && pnpm -r build   # required before pi install
pi install .
```

Verify in a **new** pi session (sessions started before the install won't see it):

- `pi list` shows the wagui package among the loaded sources
- the skills `wg-spec`, `wg-spike`, `wg-implement`, `wg-reverse`, `wg-reverse-run` appear in the session
- the MCP tools are reachable (ask the agent to call a wagui tool, e.g. `wg_reverse_report`)

**Canonical registration:** on pi versions with `pi.registerMcpServer` (e.g. pi-rust), the extension above is the only MCP setup you need. On versions without that API the extension prints a warning and you register the server manually instead:

```bash
pi mcp add wagui -- node "$PWD/packages/mcp/dist/index.js"
```

Don't do both: the extension and `pi mcp add` register the same server name ("wagui").

### Basic Usage

```bash
# 1. Populate spec store from batch files
node --import tsx spike/scripts/populate-store.ts sed

# 2. Run a review session
node --import tsx spike/scripts/run-review-session.ts sed 50

# 3. Check for drift
npx tsx packages/core/scripts/wg-check-drift.ts \
  spike/runs/phase1/sed/store \
  spike/targets/sed \
  spike/runs/phase1/sed/facts/facts.json
```

## 📚 Documentation

### Getting Started

- **[Quick Reference Card](docs/QUICK-REFERENCE.md)** - One-page cheat sheet for common tasks
- **[Usage Guide](docs/REVIEW-SYSTEM-USAGE.md)** - Complete guide to using the review system
- **[Video Tutorial Scripts](docs/VIDEO-TUTORIAL-SCRIPTS.md)** - Scripts for recording 5 tutorials (~42 min)

### Project Information

- **[Project Summary](PROJECT-SUMMARY.md)** - Comprehensive overview of the entire project
- **[Phase 1 Report](spike/REPORT-phase1.md)** - Spec store foundation acceptance report
- **[Phase 2 Report](spike/REPORT-phase2.md)** - Review infrastructure acceptance report
- **[Phase 3 Report](spike/REPORT-phase3.md)** - Multi-language extraction & delivery acceptance report
- **[Phase 4 Completion](PHASE4-COMPLETION.md)** - GNU sed TypeScript reimplementation summary

### API & Skills

- **[Review Prompt](docs/phase2-review-prompt.md)** - Review prompt template for AI agents
- **[Review Skill](docs/phase2-review-skill.md)** - Review skill specification

## 🏗️ Architecture

### Components

```
wagui/
├── packages/
│   ├── core/           # Core spec store and verification
│   │   ├── src/
│   │   │   ├── store/      # Spec store (SQLite + Markdown)
│   │   │   ├── verify/     # Verification (coverage, drift, fidelity)
│   │   │   ├── facts/      # Fact extraction (tree-sitter)
│   │   │   └── models/     # Data models
│   │   └── scripts/        # CLI tools
│   └── mcp/            # MCP server with 16 tools
├── spike/
│   ├── targets/        # Source code (sed, cJSON)
│   ├── runs/           # Spec store and batches
│   └── scripts/        # Utility scripts
├── implementations/
│   └── sed/            # GNU sed TypeScript reimplementation (Phase 4)
└── docs/               # Documentation
```

### Data Flow

```
Source Code
    ↓
Tree-sitter Parsing
    ↓
Fact Extraction
    ↓
Spec Generation
    ↓
Store Population
    ↓
Citation Verification
    ↓
Review Session
    ↓
Drift Detection
    ↓
Spec-Code Alignment
```

## 🔧 MCP Tools

wagui provides 16 MCP tools for AI agent integration:

### Store & Spec Tools
- `wg_store_open` - Open (or reuse) a SpecStore at a root and make it current for the spec tools
- `wg_spec_get` - Get one spec node by id from the current store
- `wg_spec_query` - Query spec nodes by status/type/nature or missing evidence
- `wg_spec_search` - Full-text (or substring fallback) search over spec nodes
- `wg_spec_upsert` - Create or update a spec node; idempotent per id, lifecycle gates enforced
- `wg_spec_transition` - Transition a spec node through the lifecycle state machine
- `wg_spec_link` - Add (or remove) a typed edge from one spec node to another
- `wg_spec_note` - Append a review note to a spec node

### Review Tools
- `wg_review_queue` - List specs in the review queue, filtered by status, with optional sampling
- `wg_review_submit` - Submit a review decision ('confirm' or 'reject'); updates status and audit log

### Verification & Drift Tools
- `wg_verify_citations` - Verify spec sources against their files; returns verdicts and pass rate
- `wg_check_drift` - Compare spec source digests against current code; reports changed/moved/missing drift
- `wg_coverage` - Report which function/macro/class facts no spec cites yet

### Fact & Export Tools
- `wg_scan` - Scan a repository for facts and write facts/facts.json (tree-sitter or external extractor)
- `wg_reverse_report` - Report spec counts, unknown ids, and citation pass rate for a store root
- `wg_export_dossier` - Render a spec store into markdown modules (dossier/) and a self-contained HTML report

See `packages/mcp/src/server.ts` for the complete tool reference.

## 📖 Usage Examples

### Example 1: Populate and Review

```bash
# Populate store
node --import tsx spike/scripts/populate-store.ts sed

# Run review session (50 specs)
node --import tsx spike/scripts/run-review-session.ts sed 50

# Check results
cat spike/runs/phase1/sed/store/specs/_meta/review-session-*.json | jq '.decisions'
```

### Example 2: Manual Review with MCP

```typescript
// Get review queue
const queue = wg_review_queue({
  root: "spike/runs/phase1/sed/store",
  status: ["under_review"],
  limit: 10
})

// Review and submit decision
wg_review_submit({
  root: "spike/runs/phase1/sed/store",
  specId: "compile.compile-string",
  decision: "confirm", // "confirm" | "reject"
  reviewer: "reviewer@example.com",
  note: "Citations verified, logic correct"
})
```

### Example 3: Check Coverage and Drift

```typescript
// Check coverage
const coverage = wg_coverage({
  root: "spike/runs/phase1/sed/store",
  module: "compile.c"
})
console.log(`Coverage: ${coverage.covered}/${coverage.denominator}`)

// Check for drift (the store already knows its source root)
const drift = wg_check_drift({
  root: "spike/runs/phase1/sed/store"
})
console.log(`Drift: ${drift.drift.length} specs`)
```

## 🧪 Testing

```bash
# Run all tests
pnpm -r test

# Run core package tests only
cd packages/core && pnpm test

# Run MCP package tests only
cd packages/mcp && pnpm test

# Run sed implementation tests only
cd implementations/sed && pnpm test
```

**Test Results:**
- Core: 159/159 passing
- MCP: 23/23 passing
- sed implementation: 254/254 passing
- Total: 436 tests, all passing

## 📊 Performance

- **Store population:** ~5 seconds for 203 specs
- **Review session:** ~2 minutes for 50 specs
- **Drift check:** ~3 seconds for 203 specs
- **Citation verification:** ~10 seconds for 206 citations

## 🎓 Tutorials

Video tutorial scripts are available for recording:

1. **Introduction** (5 min) - Overview and architecture
2. **Store Population** (8 min) - Loading specs from batch files
3. **Review Session** (10 min) - Automated and manual reviews
4. **Drift Detection** (7 min) - Identifying and fixing drift
5. **MCP Tools** (12 min) - Advanced automation with MCP

See [Video Tutorial Scripts](docs/VIDEO-TUTORIAL-SCRIPTS.md) for complete scripts.

## 🔍 Use Cases

### 1. Large Codebase Management
- Extract specs from thousands of functions
- Maintain spec-code alignment
- Track changes over time

### 2. Team Collaboration
- Review workflows with audit trails
- Multiple reviewers with attribution
- Complete history of decisions

### 3. Continuous Integration
- Automated drift detection
- Coverage monitoring
- Spec quality validation

### 4. Knowledge Management
- Document code behavior
- Link specs to source code
- Maintain institutional knowledge

## 🚦 Status

### ✅ Completed

- **Phase 1:** Spec Store Foundation
  - 336 specs created (203 sed + 133 cJSON)
  - 100% citation verification
  - Complete audit trails

- **Phase 2:** Collaboration & Review
  - 16 MCP tools operational
  - Live review session executed
  - Drift detection demonstrated

- **Phase 3:** Multi-language extraction & delivery
  - 3a-1: reverse-engineering orchestrator (checkpoint ledger, citation gate, pre-screen, close-run CLI)
  - 3a-2: curl portability proof run (373 specs confirmed, drift clean)
  - 3a-3: Python extractor protocol proof (tabulate)
  - 3b: Dossier generator (markdown + self-contained HTML) and pi packaging

- **Phase 4:** GNU sed TypeScript reimplementation
  - Oracle harness + characterization framework + wg-implement skill
  - 12/12 implementation tasks shipped; full testsuite triaged

- **Phase 5:** Performance validation on curl (313K LOC) — exit criteria met

- **Perl support (2026-12-11):** 13th language — tree-sitter-perl (ESM grammar preloaded via TLA), golden-master tested (7 facts), smoke-verified

- **Verilog/SystemVerilog support (2026-12-11):** 12th language — tree-sitter-systemverilog, golden-master tested, smoke-verified on 5 real repositories

### 📋 Future Enhancements

- Implement rejection workflow (successor edges)
- Improve review criteria (more sophisticated validation)
- Add coverage reporting per module
- Enhance drift detection with line-level tracking
- Create web interface for review sessions
- Integrate with CI/CD for automated drift checking

## 🤝 Contributing

This project was developed as part of a specification management system implementation. For questions or contributions, please refer to the documentation.

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

Copyright (c) 2026 Nowng

## 🙏 Acknowledgments

- Built with [tree-sitter](https://tree-sitter.github.io/tree-sitter/) for parsing
- Uses [Model Context Protocol](https://modelcontextprotocol.io/) for AI integration
- Inspired by needs of large-scale codebase management

## 📞 Support

- **Documentation:** See `docs/` directory
- **Quick Reference:** `docs/QUICK-REFERENCE.md`
- **Usage Guide:** `docs/REVIEW-SYSTEM-USAGE.md`
- **Project Summary:** `PROJECT-SUMMARY.md`

---

**Project Status:** ✅ COMPLETE AND PRODUCTION READY  
**Total Development Time:** ~6.5 hours  
**Final Version:** 1.0  
**Last Updated:** 2026-12-11
