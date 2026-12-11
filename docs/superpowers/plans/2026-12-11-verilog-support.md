# Verilog Language Support — Implementation Plan

> **Status: COMPLETE (2026-12-11)** — all three tasks shipped but checkbox tracking was not maintained during execution. Evidence: commits `8a819ce` (feat: Verilog language support), `d09eb1c` (golden master), `019f551` (real-repo smoke results — see the Results section at the end of Task 3); smoke-verified on 5 real repositories.

Date: 2026-12-11 · Spec: `docs/superpowers/specs/2026-12-11-verilog-support-design.md` (approved 2026-12-11, errata applied)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (this session) or superpowers:subagent-driven-development (parallel dispatch) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

## Goal

Make wagui's fact extractor support Verilog/SystemVerilog source files (`.v` `.sv` `.vh` `.svh`) so `scanRepo` extracts functions, tasks, modules, macros, includes, interfaces, classes, and packages from HDL repos (picorv32, riscv, biriscv, verilog-ethernet, ip-cores) instead of skipping them.

## Environment facts (verified 2026-12-11)

- `tree-sitter-systemverilog@0.5.0` (gmlarumbe) has prebuilt binaries — `pnpm add` compiles nothing. Verified in spike `/tmp/tsv-spike`.
- Query node names below were verified against the live CST on real repos; the design doc's original guesses (`task_prototype`, `interface_header`, `class_header`, `package_header`) do not exist and were corrected via errata.
- Interfaces emit `interface_ansi_header` whether or not they have a port list; one pattern covers both.
- Identifier captures make every verilog fact single-line (`startLine == endLine` = the name line). Accepted trade-off: digests pin the definition line, not the body (consistent with C-family citation anchoring on the name).
- `SAMPLES` in `languages.test.ts` is typed `Record<LanguageId, string>` — adding `"verilog"` to `LanguageId` breaks compilation until `SAMPLES` gains a `verilog` entry. This is the TDD forcing function; do not work around it.
- `scripts/copy-queries.mjs` copies the whole `src/facts/queries/` directory — no change needed.
- Golden-master test (`golden-master.test.ts`) compares `factCount`, sorted `kind:name` lists, and per-fact `kind/name/startLine/endLine` (≥90%); `digest` and `file` fields are informational only. `repoRoot` there is 6 levels up from `fixtures/langs` (i.e. the parent of the wagui repo), so golden `file` paths carry a `wagui/` prefix.
- `scanRepo` default `outPath` = `<repoRoot>/facts/facts.json`; smoke runs against `/tmp` clones so pollution is harmless.
- Golden fixture convention: generator scripts live in `fixtures/langs/` (`golden-bash.sh`, `golden-php.php`, `golden-ruby.rb`, `golden-rust.rs`); golden JSON in `fixtures/langs/golden/`.

## Decisions (locked at plan time)

1. **One registry entry, one query file.** `verilog` id; grammar `tree-sitter-systemverilog`; extensions `.v .sv .vh .svh`. SV is a Verilog superset — no separate `systemverilog` id in v1.
2. **No preprocessor.** `include` expansion and `define` expansion are out of scope; ERROR nodes from unknown macros are tolerated (the grammar degrades gracefully — verified: 11 facts extracted from a fixture containing `` `SAMPLE_WIDTH'b0 `` with 3 ERROR nodes).
3. **No VHDL.** No maintained npm grammar; GHDL-based follow-up only (design §7).
4. **`factName` gets two additive branches** (design §4.3) — no existing grammar in the registry produces `simple_identifier` captures, and the include branch only widens an existing special case.
5. **Golden master pins the fixture exactly** (11 facts), same discipline as rust/bash/php/ruby.

## File structure

| File | Action | Responsibility |
|---|---|---|
| `packages/core/package.json` | Modify | add `tree-sitter-systemverilog` dependency |
| `packages/core/src/facts/queries/verilog.scm` | Create | 9 capture patterns (design §4.2) |
| `packages/core/src/facts/languages.ts` | Modify | `LanguageId` += `verilog`; registry entry; `factName` += 2 branches |
| `packages/core/src/facts/__tests__/fixtures/langs/sample.v` | Create | verilog fixture (content below; extracts exactly 11 facts) |
| `packages/core/src/facts/__tests__/languages.test.ts` | Modify | SAMPLES += verilog; count test 11→12; extension assertions |
| `packages/core/src/facts/__tests__/fixtures/langs/golden-verilog.ts` | Create | golden JSON generator (tsx) |
| `packages/core/src/facts/__tests__/fixtures/langs/golden/verilog.json` | Create | golden master: 11 facts |
| `packages/core/src/facts/__tests__/golden-master.test.ts` | Modify | add `"verilog"` to the language list |

## Global Constraints

- TypeScript strict; no `any`; follow existing `languages.ts` style.
- Every task ends with the full suite green: `cd packages/core && pnpm test` (vitest run), then commit.
- Commit after every task batch (3a3 binding lesson: never claim completion without same-turn on-disk verification).
- Do not touch `scan.ts`, `copy-queries.mjs`, or `CAPTURE_KIND` — no changes needed there.
- Query file and registry entry must land in the same commit (registry `loadQuery` runs at module import).

---

### Task 1: Verilog extraction (dependency + registry + query + fixture + tests)

**Files:**
- Modify: `packages/core/package.json`
- Create: `packages/core/src/facts/queries/verilog.scm`
- Modify: `packages/core/src/facts/languages.ts`
- Create: `packages/core/src/facts/__tests__/fixtures/langs/sample.v`
- Modify: `packages/core/src/facts/__tests__/languages.test.ts`

**Interfaces:**
- Consumes: `LANGUAGE_REGISTRY: Record<LanguageId, LanguageSpec>` (languages.ts), `loadQuery(id)`, existing `factName(node: TSNode): string`.
- Produces: `LanguageId` gains `"verilog"`; `languagesForFile("rtl.v")?.id === "verilog"`; `extractFacts` returns 11 facts for `sample.v` with ids `kind:name:startLine`.

- [ ] **Step 1: Write the failing tests.**

In `packages/core/src/facts/__tests__/languages.test.ts`:

a) Add to `SAMPLES` (line ~11):
```ts
  verilog: "sample.v",
```

b) Change the coverage test title and bound (line ~29):
```ts
  it("covers 12 languages (7 v1 + 4 Phase 5 + verilog)", () => {
```
and update its body to expect 12 (`expect(Object.keys(LANGUAGE_REGISTRY).length).toBe(12)` or whatever the current assertion is — read the test body first).

c) Add extension assertions after line ~68:
```ts
    expect(languagesForFile("rtl.v")?.id).toBe("verilog");
    expect(languagesForFile("rtl.SV")?.id).toBe("verilog");
    expect(languagesForFile("defs.vh")?.id).toBe("verilog");
    expect(languagesForFile("defs.svh")?.id).toBe("verilog");
```

d) Run: `cd packages/core && npx vitest run src/facts/__tests__/languages.test.ts`
Expected: FAIL — TypeScript error that `verilog` is not assignable to `LanguageId` (SAMPLES is `Record<LanguageId, string>`), or fixture-not-found. Record the exact failure output.

- [ ] **Step 2: Add the dependency.**

```bash
cd packages/core && pnpm add tree-sitter-systemverilog@^0.5.0
```
Expected: installs with prebuilt binary; no compile step. Verify: `node -e "console.log(require('tree-sitter-systemverilog'))"` prints an object (not throws).

- [ ] **Step 3: Create `packages/core/src/facts/queries/verilog.scm`** with exactly this content (all patterns CST-verified):

```scheme
; modules — ANSI and non-ANSI styles
(module_declaration (module_ansi_header (simple_identifier) @mod))
(module_declaration (module_nonansi_header (simple_identifier) @mod))

; functions and tasks (both map to kind "function")
(function_declaration (function_body_declaration (simple_identifier) @fn))
(task_declaration (task_body_declaration (simple_identifier) @fn))

; macros and includes
(text_macro_definition (text_macro_name (simple_identifier) @macro))
(include_compiler_directive) @include

; SV containers (all map to kind "block")
(interface_declaration (interface_ansi_header (simple_identifier) @interface))
(class_declaration name: (simple_identifier) @class)
(package_declaration (simple_identifier) @class)
```

- [ ] **Step 4: Edit `packages/core/src/facts/languages.ts`** — three changes:

a) Add `| "verilog"` to the `LanguageId` union (after `"ruby"`).

b) Add the registry entry after `ruby` (same commit as the query file — `loadQuery` runs at import):
```ts
  verilog: {
    id: "verilog",
    extensions: [".v", ".sv", ".vh", ".svh"],
    grammarPackage: "tree-sitter-systemverilog",
    query: loadQuery("verilog"),
  },
```

c) Extend `factName` (line ~203). Widen the include special case and add a `quoted_string` lookup:
```ts
  if (node.type === "preproc_include" || node.type === "include_compiler_directive") {
    // Name includes by their header text, e.g. `<sed.h>`, `"sed.h"`, `"sample_defs.vh"`.
    const lib =
      findFirstNode(node, "system_lib_string") ??
      findFirstNode(node, "string_literal") ??
      findFirstNode(node, "string") ??
      findFirstNode(node, "quoted_string");
    if (lib) return lib.text;
  }
```
And insert before the `const first = node.children.find(...)` fallback:
```ts
  // SystemVerilog declarations are named through a nested `simple_identifier`
  // under a header node; the identifier itself is the fact's name.
  if (node.type === "simple_identifier") return node.text;
```
(No `CAPTURE_KIND` change: `mod`→block, `fn`→function, `macro`→macro, `include`→include, `interface`/`class`→block already exist.)

- [ ] **Step 5: Create `packages/core/src/facts/__tests__/fixtures/langs/sample.v`**

Content (55 lines, CST-verified; contains one intentional ERROR-tolerance case `` `SAMPLE_WIDTH'b0 ``):

```verilog
`define SAMPLE_WIDTH 8
`define SAMPLE_BUS   15:0

`include "sample_defs.vh"

module ansi_sample #(
  parameter WIDTH = 8
) (
  input  wire             clk,
  input  wire [WIDTH-1:0] data_in,
  output wire [WIDTH-1:0] data_out
);
  assign data_out = data_in;
endmodule

module nonansi_sample (clk, rst_n, state);
  input  clk;
  input  rst_n;
  output reg [2:0] state;
  always @(posedge clk) begin
    if (!rst_n) state <= 3'b0;
  end
endmodule

module top_sample;
  function [7:0] add;
    input [7:0] a;
    input [7:0] b;
    add = a + b;
  endfunction

  task do_sample;
    begin
      $display("sample");
    end
  endtask

  genvar i;
  generate
    for (i = 0; i < 2; i = i + 1) begin : gen_block
      wire [`SAMPLE_WIDTH'b0 placeholder] = 1'b0;
    end
  endgenerate
endmodule

interface bus_if;
  logic valid;
endinterface

class sample_driver;
  int count;
endclass

package sample_pkg;
  typedef enum logic { IDLE, BUSY } state_t;
endpackage
```

Expected extraction (11 facts, all single-line — `startLine == endLine` = name line):

| id | kind | line |
|---|---|---|
| `macro:SAMPLE_WIDTH:1` | macro | 1 |
| `macro:SAMPLE_BUS:2` | macro | 2 |
| `include:"sample_defs.vh":4` | include | 4 |
| `block:ansi_sample:6` | block | 6 |
| `block:nonansi_sample:16` | block | 16 |
| `block:top_sample:25` | block | 25 |
| `function:add:26` | function | 26 |
| `function:do_sample:32` | function | 32 |
| `block:bus_if:46` | block | 46 |
| `block:sample_driver:50` | block | 50 |
| `block:sample_pkg:54` | block | 54 |

(Line numbers re-verified 2026-12-11 against the on-disk fixture during Task 1 execution — this table is the verified truth.)

- [ ] **Step 6: Run tests.**

```bash
cd packages/core && npx vitest run src/facts/__tests__/languages.test.ts && pnpm test
```
Expected: languages.test.ts fully green (12-language coverage, verilog sample extraction, extension assertions); full suite green.

- [ ] **Step 7: Commit.**
```bash
git add packages/core/package.json pnpm-lock.yaml packages/core/src/facts/queries/verilog.scm packages/core/src/facts/languages.ts packages/core/src/facts/__tests__/fixtures/langs/sample.v packages/core/src/facts/__tests__/languages.test.ts
git commit -m "feat(core): add Verilog language support (tree-sitter-systemverilog)"
```

---

### Task 2: Golden master for verilog

**Files:**
- Create: `packages/core/src/facts/__tests__/fixtures/langs/golden-verilog.ts`
- Create: `packages/core/src/facts/__tests__/fixtures/langs/golden/verilog.json`
- Modify: `packages/core/src/facts/__tests__/golden-master.test.ts`

**Interfaces:**
- Consumes: `extractFacts(filePath, repoRoot, spec)`, `LANGUAGE_REGISTRY` (Task 1 output), `sample.v` fixture (Task 1).
- Produces: `golden/verilog.json` with `{language, fixture, factCount, facts[]}`; `"verilog"` in the golden-master language list.

- [ ] **Step 1: Create the generator** `fixtures/langs/golden-verilog.ts`:

```ts
/**
 * Regenerate golden/verilog.json from sample.v.
 * Run: cd packages/core && npx tsx src/facts/__tests__/fixtures/langs/golden-verilog.ts
 */
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractFacts, LANGUAGE_REGISTRY } from "../../../languages.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../../../../"); // parent of wagui repo (golden convention)
const fixturePath = resolve(here, "sample.v");

const facts = extractFacts(fixturePath, repoRoot, LANGUAGE_REGISTRY.verilog);
const golden = {
  language: "verilog",
  fixture: "sample.v",
  factCount: facts.length,
  facts,
};
const outPath = resolve(here, "golden/verilog.json");
writeFileSync(outPath, JSON.stringify(golden, null, 2) + "\n");
console.log(`wrote ${outPath} (${facts.length} facts)`);
```

- [ ] **Step 2: Generate and verify.**

```bash
cd packages/core && npx tsx src/facts/__tests__/fixtures/langs/golden-verilog.ts
```
Expected: `wrote .../golden/verilog.json (11 facts)`. Then open the JSON and check the 11 `kind:name` pairs match Task 1 Step 5's table exactly (macro×2, include×1, block×6, function×2). If the count is not 11, STOP — do not hand-edit the JSON; debug the extraction first (check the query file and factName branches).

- [ ] **Step 3: Wire into the golden test.**

In `golden-master.test.ts`: add `"verilog"` to the language list (`PHASE5_LANGUAGES`), and update its name/comment and the `describe` title to reflect that the list now covers Phase 5 + verilog (minimal rename, e.g. `GOLDEN_LANGUAGES`, describe `"golden-master tests (Phase 5 + verilog)"`). Do not change the comparison logic.

- [ ] **Step 4: Run the full suite.**

```bash
cd packages/core && pnpm test
```
Expected: golden-master verilog case green (count 11, names match, 100% accuracy); everything else unchanged.

- [ ] **Step 5: Commit.**
```bash
git add packages/core/src/facts/__tests__/fixtures/langs/golden-verilog.ts packages/core/src/facts/__tests__/fixtures/langs/golden/verilog.json packages/core/src/facts/__tests__/golden-master.test.ts
git commit -m "test(core): golden master for verilog extraction"
```

---

### Task 3: Real-repo smoke check

**Files:** none committed except the results table appended to this plan.

**Interfaces:**
- Consumes: Task 1 registry entry via `scanRepo` (`packages/core/src/facts/scan.ts`).
- Produces: pass/fail record for the 5 target repos; results table appended under this heading and committed.

- [ ] **Step 1: Clone the target repos (shallow).**

```bash
mkdir -p /tmp/verilog-smoke && cd /tmp/verilog-smoke
for r in YosysHQ/picorv32 ultraembedded/riscv ultraembedded/biriscv alexforencich/verilog-ethernet fabriziotappero/ip-cores; do
  [ -d "$(basename $r)" ] || git clone --depth 1 "https://github.com/$r"
done
```

- [ ] **Step 2: Write the smoke script** at `/tmp/smoke-verilog.ts` (absolute imports; run with tsx from packages/core):

```ts
import { scanRepo } from "/mnt/md0/raid0_home/sensei/works/wagui/packages/core/src/facts/scan.js";

const repos = ["picorv32", "riscv", "biriscv", "verilog-ethernet", "ip-cores"];
for (const repo of repos) {
  const root = `/tmp/verilog-smoke/${repo}`;
  try {
    const res = scanRepo({ repoRoot: root });
    const v = res.byLanguage.verilog ?? 0;
    console.log(`${repo}: files=${res.fileCount} verilogFacts=${v} ${v > 0 ? "PASS" : "FAIL"}`);
  } catch (e) {
    console.log(`${repo}: THREW ${(e as Error).message} FAIL`);
  }
}
```

- [ ] **Step 3: Run and record.**

```bash
cd /mnt/md0/raid0_home/sensei/works/wagui/packages/core && npx tsx /tmp/smoke-verilog.ts
```
Pass criteria: no repo throws; every repo reports `verilogFacts > 0`. Reference numbers from the spike: picorv32 previously yielded 61 module facts despite parse errors. Any repo with `FAIL` or a throw is a blocker — debug before committing.

- [ ] **Step 4: Append results and commit.**

Append the results table under this task heading in `docs/superpowers/plans/2026-12-11-verilog-support.md`, then:
```bash
git add docs/superpowers/plans/2026-12-11-verilog-support.md
git commit -m "docs(plans): verilog real-repo smoke results"
```

**Results (2026-12-11, run from packages/core via `npx tsx /tmp/smoke-verilog.ts`):**

| repo | files | verilogFacts | result |
|---|---|---|---|
| picorv32 | 94 | 103 | PASS |
| riscv | 75 | 429 | PASS |
| biriscv | 67 | 434 | PASS |
| verilog-ethernet | 726 | 486 | PASS |
| ip-cores | 1 | 1 | PASS (see note) |

Note — ip-cores: the default branch contains only README.md; the ~860 IP cores live in 859 separate branches, one core per branch. Smoke ran against branch `communication_controller_documented_verilog_uart` (single-file core `uart.v`) after `git fetch --depth 1` + checkout; the earlier default-branch run correctly reported FAIL (no Verilog files to scan), not an extractor bug. picorv32's 103 facts vs the spike's 61 module facts is consistent: `byLanguage` counts all fact kinds (modules + functions + tasks + macros + includes), not just modules.

---

## Self-review (author)

- Spec coverage: design §4.1–4.3 → Task 1 Steps 2–4; §5.1 fixture tests → Task 1 Steps 1/5/6; §5.2 golden master → Task 2; §5.3 smoke → Task 3. §7 follow-ups explicitly out of scope (no preprocessor, no VHDL) — no task covers them by design.
- Type consistency: `LanguageId` union member `"verilog"` matches `SAMPLES` key, registry key, and `golden-verilog.ts`'s `LANGUAGE_REGISTRY.verilog`; query capture names (`mod/fn/macro/include/interface/class`) all exist in `CAPTURE_KIND`.
- Placeholder scan: none — all file contents and commands are literal.
- Known risk: sample.v line numbers in Task 1 Step 5's table assume the fixture is written exactly as given; the step says to re-verify together if shifted.