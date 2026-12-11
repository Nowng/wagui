# Verilog Language Support — Design Document

Date: 2026-12-11
Status: approved by owner 2026-12-11 (errata applied 2026-12-11: query patterns and paths corrected against live CST probes)
Author: pi agent session (brainstormed with the owner)
Language rule (owner, 2026-12-06): all generated docs and code comments are written in American English.

## 1. Intent and Why

The owner wants wagui's fact extraction to cover Verilog HDL codebases (RTL). Owner decision (2026-12-11): **adopt `tree-sitter-systemverilog`** as the grammar. Feasibility was validated by parsing five real-world repositories in full before this document was written:

| Repo | .v files | Files with ERROR nodes | Cause of errors |
|------|----------|------------------------|-----------------|
| YosysHQ/picorv32 | 41 | 12 | Macro-defined module instantiations (`` `PICORV32_REGS cpuregs (...) ``) |
| ultraembedded/riscv | 43 | 6 | Macro used as sized-literal width (`` `PCINFO_W'b0 ``) |
| ultraembedded/biriscv | 42 | 6 | Same as riscv (shared lineage) |
| alexforencich/verilog-ethernet | 461 | 0 | — (115 files use SV syntax: `logic`, `always_ff`, ...) |
| fabriziotappero/ip-cores | 22 | 3 | `bit` used as an identifier (SV reserved word) |

Key measurements:

- Textual macro substitution on `riscv_pipe_ctrl.v` reduces its 13 ERROR nodes to 0 — the grammar itself is sound; residual errors come from unresolved `` `define `` expansion, which tree-sitter does not do.
- Files with ERROR nodes still yield correct facts (picorv32: 61 modules extracted despite errors) — tree-sitter's partial-tolerance is sufficient for fact extraction.
- Non-ANSI module style (`module foo(a,b);` + separate `input` declarations) parses fine but needs its own query pattern (`module_nonansi_header`), not just `module_ansi_header`.

## 2. Goals / Non-goals

### Goals

- **G1**: Register `verilog` as a language in `LANGUAGE_REGISTRY`; `wg_scan` extracts facts (modules, functions, tasks, macros, includes, interfaces, classes, packages) from `.v`/`.sv` files.
- **G2**: Facts from files with partial ERROR nodes are still extracted (tolerant extraction, no requirement of error-free parses).
- **G3**: Fixture-based unit tests covering both module declaration styles, macros, includes, tasks, and a macro-width idiom (expected ERROR tolerance).

### Non-goals (v1)

- **No preprocessor.** No `include` resolution, no `` `define `` expansion, no `` `ifdef `` evaluation. Resolved by an external extractor later if needed (see §7).
- **No VHDL.** No maintained npm tree-sitter VHDL grammar exists; `.vhd`/`.vhdl` files are out of scope.
- **No simulation/synthesis tooling** (Verilator, Icarus, Yosys) in the fact pipeline.
- **No semantic analysis** (width/type checking, elaboration). Facts are structural only.

## 3. Constraints

- Grammar: `tree-sitter-systemverilog` (gmlarumbe), npm version `^0.5.0`. Implements SystemVerilog 1800-2023, a superset of Verilog-2001. Ships prebuilt binaries via node-addon-api + prebuildify — no compilation at install, consistent with the D10 package-install constraint.
- Must work with the existing `tree-sitter` `^0.25` Node bindings (verified in spike; the older `tree-sitter-verilog` package is ABI-incompatible and was rejected).
- `CAPTURE_KIND` needs no change: it already maps the needed capture names (`mod`, `fn`, `macro`, `include`, `interface`, `class`).
- `factName` needs two small additive branches (see §4.3): SystemVerilog captures land on `simple_identifier` nodes, and include directives need name extraction like C's `preproc_include`.
- Query files stay in `packages/core/src/facts/queries/<id>.scm` and ship via `scripts/copy-queries.mjs` (whole-directory copy; no script change).

## 4. Design

### 4.1 Registry entry

```ts
// languages.ts
export type LanguageId = ... | "verilog";

verilog: {
  id: "verilog",
  extensions: [".v", ".sv", ".vh", ".svh"],
  grammarPackage: "tree-sitter-systemverilog",
  query: loadQuery("verilog"),
},
```

Notes:

- The id is `verilog` even though the grammar is SystemVerilog: SV is a superset, and the owner's target repos use `.v`.
- `.sv`/`.svh` are included because the grammar parses full SV; `.vh`/`.svh` are treated as Verilog headers, mirroring how C treats `.h`.
- Extension matching is case-insensitive via `languagesForFile`, so `.V`/`.SV` work.
- No name collisions: no existing language claims these extensions.

### 4.2 Query file (`packages/core/src/facts/queries/verilog.scm`)

Patterns verified against the live CST on 2026-12-11 (node names are from the gmlarumbe grammar; earlier drafts of this section used guessed node names — `task_prototype`, `interface_header`, `class_header`, `package_header` — none of which exist):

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

; SV containers (present in verilog-ethernet and ip-cores; all map to kind "block")
(interface_declaration (interface_ansi_header (simple_identifier) @interface))
(class_declaration name: (simple_identifier) @class)
(package_declaration (simple_identifier) @class)
```

- `interface` capture maps to existing kind `block`; `class`/`package` reuse `class` → `block`.
- The grammar emits `interface_ansi_header` for both port-list and port-less interfaces (no `interface_nonansi_header` match was observed); one pattern covers both.
- Identifier captures make every verilog fact single-line (`startLine == endLine` = the name line). Accepted trade-off: digests pin the definition line, not the body; body-only edits do not flag drift. Consistent with citation anchoring on the name.
- Deliberately not captured in v1: parameters, port declarations, always blocks, generate blocks — too noisy for spec mining; revisit if owners ask.

### 4.3 `factName` additions (languages.ts)

`factName` derives a fact's name from the captured node. Verilog captures land on `simple_identifier` nodes, which would otherwise fall through to the `type@line` fallback. Two additive branches:

```ts
// SystemVerilog declarations are named through a nested `simple_identifier`
// under a header node; the identifier itself is the fact's name.
if (node.type === "simple_identifier") return node.text;

// Include directives: name by quoted header text, like C's `preproc_include`.
if (node.type === "preproc_include" || node.type === "include_compiler_directive") {
  // ... existing system_lib_string / string_literal / string lookup,
  //     extended with findFirstNode(node, "quoted_string")
}
```

Both branches are additive: no existing grammar in the registry produces `simple_identifier` captures, and the include branch only widens the existing special case.

### 4.3 Dependency

Add to `packages/core/package.json`:

```json
"tree-sitter-systemverilog": "^0.5.0"
```

### 4.4 Error tolerance

No code change needed: `extractFacts` walks the CST and queries matches survive ERROR nodes. Documented behavior: a file with N ERROR nodes still contributes all matched facts. (If a future repo shows ERROR nodes swallowing large regions, that is the trigger for the §7 preprocessor follow-up.)

## 5. Test plan

1. `packages/core/src/facts/__tests__/languages.test.ts`: bump the language-count assertion from 11 to 12 and add `"verilog"` to the expected list.
2. New fixture `packages/core/src/facts/__tests__/fixtures/langs/sample.v` covering: ANSI module, non-ANSI module, `` `define ``/`` `MACRO `` usage (including the `` `MACRO'b0 `` width idiom → partial ERROR tolerated), `` `include ``, task, function, and one generate block.
3. Fixture scan assertion test mirroring the existing per-language fixture tests (expected fact kinds/counts).
4. Real-repo smoke check (manual, documented in the plan, repos not committed): clone the five repos above, run `wg_scan`, and confirm the table in §1 is reproduced with facts extracted and no extraction crashes.

## 6. File change summary

| File | Change |
|------|--------|
| `packages/core/package.json` | add `tree-sitter-systemverilog` dependency |
| `packages/core/src/facts/languages.ts` | add `"verilog"` to `LanguageId` + registry entry; `factName` += simple_identifier and include_compiler_directive branches (§4.3) |
| `packages/core/src/facts/queries/verilog.scm` | new query file |
| `packages/core/src/facts/__tests__/languages.test.ts` | 11 → 12 languages |
| `packages/core/src/facts/__tests__/fixtures/langs/sample.v` | new fixture |
| `packages/core/src/facts/__tests__/` (fixture scan test) | new assertions for sample.v |
| `docs/QUICK-REFERENCE.md` (language list, if present) | mention Verilog support |

## 7. Follow-ups (explicitly out of scope for v1)

- **Preprocessor via external extractor**: a `verilog-pp` extractor (iverilog `-E` or a small built-in `` `define ``/`` `include `` expander) to reach zero-ERROR parses on macro-heavy repos. Trigger: fact loss observed on real repos.
- **VHDL**: revisit when a maintained grammar or GHDL-based extractor is viable (ip-cores carries 19 VHDL files).
- **Elaboration-aware facts** (parameterized module instances): needs a semantic tool (slang), not tree-sitter.

## 8. Risks

| Risk | Mitigation |
|------|------------|
| Grammar node names drift between versions | Pin `^0.5.0`, fixture tests fail loudly on grammar updates |
| `bit`-as-identifier files (ip-cores) produce ERROR regions | Accept in v1 (facts still extracted); document in fixture |
| `.svh`/`.vh` headers parsed as full SV cause noise | Queries are structural; noise is bounded to facts owners did not ask for anyway |
| Prebuilt binary unavailable for a platform | Falls back to node-gyp build like other tree-sitter deps; same failure mode as existing languages |