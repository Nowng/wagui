# Phase 3a-3 Implementation Plan — Python Extractor + Kind Generalization + Protocol Proof Run

Date: 2026-12-07 · Spec: `docs/superpowers/specs/2026-12-06-wagui-phase3-design.md` §3a-3 + §3a exit criteria · Predecessor run: `spike/runs/phase3/curl/` (3a-2, complete, 373/373 confirmed)

## Goal

Prove the external-extractor protocol carries a real, non-C parser: a stdlib-`ast` Python extractor, a small TDD core change (fact `kind` generalization), an end-to-end orchestrated mining run against a small pure-Python target (`tabulate`), with its own verify-log. Phase 3a exit criteria are met when this plan is done; `spike/REPORT-phase3.md` and workstream 3b are separate plans.

## Environment facts (verified 2026-12-07)

- Python: `/usr/bin/python3`, v3.14.4 (stdlib `ast` has `end_lineno` since 3.8 — fine).
- Tests: `pnpm -r test` → core (vitest, 103 passing) + mcp (13 passing). Run single file: `cd packages/core && npx vitest run src/verify/__tests__/coverage.test.ts`.
- Scripts run via `npx tsx spike/scripts/<name>.ts` (NOT `node` — `.mts`/TS extension issue hit in 3a-2).
- Repo conventions: commits like `spike(phase3): ...`, `docs(spike): ...`; chat with owner in Traditional Chinese, repo docs in American English; `confirmed` is human-gated (owner-only decisions via `wg_spec_transition` by `owner-session-1`).
- 3a-2 lessons that stay binding: never claim completion without same-turn on-disk verification; never write spec bodies without reading cited ranges first; commit after every batch; verify workspace state (git log + counts) after any session interruption.

## Decisions (locked at plan time)

1. **Kind generalization = enum extension, not a language field.** Extend `FactNodeSchema.kind` with `"class"` and `"import"` (the spec's own example). Additive → existing C stores untouched, no migration. Rationale: a `language` field would ripple through every consumer (coverage, backlog, drift, upsert, dossier) for no benefit the run needs; the enum change is 3 lines + denominator sets.
2. **Definition-like kinds (coverage/backlog denominator) = `function | macro | class`.** `import`, `include`, `block`, `annotation` stay reference-like (excluded from denominator, same as today's includes).
3. **The extractor emits `function` and `class` facts only** — no `import` facts. Imports are excluded from the denominator anyway, so import facts would never reach the mining backlog (YAGNI). The spec-node mapping note "import → dependency `impl-note`" stays a future convention, not built here. The `"import"` enum value exists and is schema-tested (Task 1) so the protocol accepts it when needed.
4. **Extractor lives at top-level `extractors/python/`** (spec: "exercised through `extractors/` + MCP `wg_scan` path"): `manifest.json` + `extract.py`. Manifest `command: "python3"`, `args: ["extractors/python/extract.py"]` (relative → callers resolve to absolute; `wg_scan` tests and the CLI wrapper handle this).
5. **Fact id convention mirrors extract-c** (`packages/core/src/facts/extract-c.ts:94`): `` `${kind}:${name}:${startLine}` ``. Ranges: `startLine = node.lineno` (the `def`/`class` keyword line — decorators excluded), `endLine = node.end_lineno` (last body line). Names: bare `node.name` (no qualification), same as C.
6. **Digest contract:** `extract.py` reproduces `packages/core/src/verify/digest.ts` `computeDigest` exactly: read file as UTF-8 → `replace("\r\n","\n")` → `split("\n")` → bounds-check → take `lines[start-1:end]` → per-line trailing-whitespace trim → `join("\n")` → `"sha256:" + hexdigest`. A protocol test cross-checks every extractor digest against core `computeDigest` on the same fixture (loud fail if they drift).
7. **New core function `scanWithExtractor`** in `packages/core/src/facts/external.ts` (collect `.py` files → `runExtractor` → write FactsFile). `wg_scan` gains optional `extractor` + `outPath` params and delegates; the tree-sitter path is unchanged. A thin CLI `spike/scripts/extract-external.ts` wraps the same function so fact regeneration is scripted and documentable in the verify-log.
8. **Target: `tabulate`** (pure Python, ~2–3k lines in `tabulate/tabulate.py`), vendored via `git clone --depth 1 https://github.com/jazzband/tabulate.git` following the existing `fetch-targets.sh` pattern. Owner may swap; the swap point is Task 9 (before any mining).
9. **Spec-node types stay within the existing enum:** Python function/class facts are mined as `impl-note` spec nodes (3a-3 spec text). No `SpecTypeSchema` change.
10. **Store/run layout mirrors 3a-2:** store root `spike/runs/phase3/tabulate/` (opened with `sourceRoot` = absolute `spike/targets/tabulate` — the `allSourcesVerified` gate requires it), facts at `spike/runs/phase3/tabulate/facts/facts.json`, batches under `.../batches/`, checkpoints under `<storeRoot>/.wagui/checkpoints/`, close-out artifacts `spike/runs/phase3/tabulate/verify-log.md` + `spike/runs/review/tabulate-session-1.md`.

## File structure

| File | Action | Responsibility |
|---|---|---|
| `packages/core/src/models/facts.ts` | modify | kind enum += `class`, `import` |
| `packages/core/src/models/__tests__/models.test.ts` | modify | enum acceptance/rejection tests |
| `packages/core/src/verify/coverage.ts` | modify | denominator = definition-like kinds; gap/kind-filter types widen |
| `packages/core/src/verify/__tests__/coverage.test.ts` | modify | class-in-denominator, import-excluded, kind-filter tests |
| `packages/core/src/verify/backlog.ts` | modify | `MiningItem.kind` widens to definition-like |
| `packages/core/src/verify/__tests__/backlog.test.ts` | modify | class items flow into batches |
| `packages/core/src/verify/__tests__/drift.test.ts` | modify | class-fact moved/changed/missing drift (proves kind-agnosticism; no drift.ts change expected) |
| `packages/core/src/facts/external.ts` | modify | += `scanWithExtractor` (+ reuse exclude list from `scan.ts`) |
| `packages/core/src/facts/__tests__/external.test.ts` | modify | scanWithExtractor test; python-protocol test with digest cross-check |
| `packages/core/src/facts/__tests__/fixtures/sample.py` | create | extractor fixture (async def, decorator, nesting, class+methods, import, trailing whitespace) |
| `packages/core/src/index.ts` | modify | export `scanWithExtractor` + types |
| `packages/mcp/src/server.ts` | modify | `wg_scan` += `outPath` + `extractor`; `wg_coverage` kind enum += `class` |
| `packages/mcp/src/__tests__/server.test.ts` | modify | wg_scan extractor-path test |
| `extractors/python/manifest.json` | create | the real extractor manifest |
| `extractors/python/extract.py` | create | stdlib-ast fact extractor (stdin JSON → stdout FactNode[]) |
| `spike/scripts/extract-external.ts` | create | CLI wrapper for scanWithExtractor |
| `spike/scripts/fetch-targets.sh` | modify | += tabulate clone |
| `spike/runs/phase3/tabulate/**` | create | store, facts, batches, checkpoints, verify-log (run artifacts) |
| `spike/runs/review/tabulate-session-1.md` | create | session log (curl-session-1.md pattern) |

## Task 0 — Branch

`git checkout -b phase3a3-python` from `main` (3a-2 pattern: feature branch, merge at end via finishing-a-development-branch).

## Task 1 — Widen the fact kind enum (TDD)

**Test first** — `packages/core/src/models/__tests__/models.test.ts` (existing cases: bad kind `"route"` rejected at :25-26, `"annotation"` accepted at :28-29):

```ts
it("accepts the class and import kinds", () => {
  expect(parseFacts([{ ...fact, kind: "class" }])[0].kind).toBe("class");
  expect(parseFacts([{ ...fact, kind: "import" }])[0].kind).toBe("import");
});
```

**Change** — `packages/core/src/models/facts.ts:12`:

```ts
kind: z.enum(["function", "macro", "include", "block", "annotation", "class", "import"]),
```

**Verify:** `pnpm -r test` green. **Commit:** `feat(core): extend fact kind enum with class and import (3a-3)`.

## Task 2 — Generalize the coverage denominator (TDD)

**Tests first** — `packages/core/src/verify/__tests__/coverage.test.ts`:

```ts
it("counts class facts in the denominator and emits class gaps", () => {
  // facts: 1 function, 1 macro, 1 class; nodes: [] → denominator 3, gaps 3,
  // gap kinds contain "class"
});
it("excludes import/include/block/annotation from the denominator", () => {
  // facts add import/include/block/annotation → denominator unchanged (3)
});
it("kind filter accepts class", () => {
  // opts {kind:"class"} → denominator 1
});
```

**Change** — `packages/core/src/verify/coverage.ts`:

```ts
export type DefinitionKind = "function" | "macro" | "class";
const DEFINITION_KINDS: ReadonlySet<string> = new Set(["function", "macro", "class"]);

export type CoverageGap = { path: string; kind: DefinitionKind; name: string; startLine: number; endLine: number };
// computeCoverage opts?: { module?: string; kind?: DefinitionKind }
// filter line becomes:  if (!DEFINITION_KINDS.has(f.kind)) return false;
// gap kind becomes:     kind: f.kind as DefinitionKind,   // filter above guarantees membership
```

(`opts.kind` runtime check `f.kind !== opts.kind` stays as-is.)

**Verify:** `pnpm -r test` green — existing C-path coverage tests must not change behavior (no `class` facts in C fact sets). **Commit:** `feat(core): coverage denominator = definition-like kinds (function|macro|class)`.

## Task 3 — Widen the mining backlog (TDD)

**Test first** — `packages/core/src/verify/__tests__/backlog.test.ts`: a fact set with a `class` gap yields a `MiningItem` with `kind: "class"` in the right file-grouped batch (≤ `batchSize`, deterministic order by `startLine`).

**Change** — `packages/core/src/verify/backlog.ts:13`:

```ts
import { computeCoverage, type DefinitionKind } from "./coverage.js";
export type MiningItem = { name: string; kind: DefinitionKind; startLine: number; endLine: number };
```

**Verify:** `pnpm -r test` green; `npx tsx spike/scripts/plan-mining.ts spike/runs/phase3/curl` still prints the same plan shape for the C store (curl store is fully covered → `totalGaps: 0`; sed/cjson stores produce function/macro items only). **Commit:** `feat(core): mining backlog carries class items`.

## Task 4 — Prove drift + source verification are kind-agnostic (TDD)

**Tests first** — `packages/core/src/verify/__tests__/drift.test.ts`: with a `class` fact — moved range → `kind: "moved"`; content changed at same range → `"changed"`; fact deleted → `"missing"`. Also one test asserting `checkSources`/`verifyStoreSpecs`-level behavior is unaffected: a spec node citing a `class` fact's exact range verifies (`ok: true`) — cite via the existing sources test pattern in `packages/core/src/verify/__tests__/` (use `checkCitation` with a `computeDigest`-produced digest).

**Change:** none expected — drift.ts groups facts by file and matches digest/range regardless of kind (confirmed by reading `packages/core/src/verify/drift.ts`); if a test fails, fix minimally and note it in the commit message.

**Verify:** `pnpm -r test` green. **Commit:** `test(core): drift and citation verification are kind-agnostic (class facts)`.

## Task 5 — `scanWithExtractor` core function (TDD)

**Change** — `packages/core/src/facts/scan.ts`: export the existing default exclude set (currently module-private `DEFAULT_EXCLUDES` = `.git, node_modules, dist, build, specs, facts, .wagui`) as `export const DEFAULT_EXCLUDES`.

**Change** — `packages/core/src/facts/external.ts`, append:

```ts
/** Recursively collect POSIX-relative paths of files matching a predicate, skipping DEFAULT_EXCLUDES dirs. */
export function collectFiles(repoRoot: string, matches: (relPath: string) => boolean): string[];

export type ScanWithExtractorResult = { fileCount: number; factCount: number; outPath: string };

/** Run an external extractor over a collected file set and persist a FactsFile. */
export function scanWithExtractor(
  repoRoot: string,
  manifest: ExtractorManifestInput,
  opts?: { outPath?: string; matches?: (relPath: string) => boolean },
): ScanWithExtractorResult;
// default matches: (p) => p.endsWith(".py"); outPath default join(repoRoot, "facts", "facts.json"), mkdir -p.
// writes { generatedAt: new Date().toISOString(), fileCount, facts } (loadFacts-compatible),
// sorted deterministically: facts by (file, startLine, name).
```

Export both from `packages/core/src/index.ts` (alongside existing `runExtractor` exports).

**Tests** — extend `packages/core/src/facts/__tests__/external.test.ts`:

```ts
it("scanWithExtractor writes a loadFacts-compatible FactsFile", () => {
  // manifest: { name:"py", languages:["python"], command:"python3",
  //             args:[join(REPO_ROOT,"extractors","python","extract.py")] }  // REPO_ROOT resolved from this test file
  // scanWithExtractor(FIXTURE_PY_DIR, manifest, { outPath: tmp }) →
  // loadFacts(tmp): fileCount === number of .py files, facts non-empty,
  // every kind in {"function","class"}, every digest matches /^sha256:/
});
it("scanWithExtractor skips excluded dirs", () => {
  // .py under node_modules/ is not counted in fileCount
});
```

Fixture dir for these tests: reuse/extend the fixture layout under `packages/core/src/facts/__tests__/fixtures/` (add `sample.py` in Task 6; for Task 5 a minimal `pkg/` dir with one `.py` + one `node_modules/skip.py` is fine — create `fixtures/scan/` if simpler).

**Verify:** `pnpm -r test` green; annotation-extractor protocol tests unchanged. **Commit:** `feat(core): scanWithExtractor — external extractor facts persisted as FactsFile`.

## Task 6 — The Python extractor + protocol proof (TDD)

**Fixture** — `packages/core/src/facts/__tests__/fixtures/sample.py`: module docstring; a decorated function; an `async def`; a nested function inside a function; a class with two methods; an `import os` line; one line with trailing whitespace inside a function body (digest-trim coverage); LF endings only.

**Extractor** — `extractors/python/extract.py` (stdlib only: `json, sys, os, ast, hashlib`):

- stdin: `{ "repoRoot": str, "files": string[] }` (POSIX-relative; absolute entries also tolerated — `os.path.join` keeps them).
- Per file: `ast.parse(source)`; collect every `FunctionDef` / `AsyncFunctionDef` (→ `kind: "function"`) and `ClassDef` (→ `kind: "class"`) at any depth via `ast.walk`.
- Fact: `{ id: f"{kind}:{name}:{node.lineno}", kind, name: node.name, file: <the entry as given>, startLine: node.lineno, endLine: node.end_lineno, digest }`.
- `digest` implements decision 6 (CRLF→LF, `split("\n")`, bounds-check `endLine <= len(lines)`, slice, per-line `rstrip()`, `"\n".join`, `"sha256:"+hexdigest`).
- Deterministic output order: `(file, startLine, name)`; print `json.dumps(facts)`; on any error print to stderr and `exit(1)` (runExtractor wraps into `extractor <name> failed: ...`).

**Manifest** — `extractors/python/manifest.json`:

```json
{
  "name": "wagui-python-ast",
  "languages": ["python"],
  "command": "python3",
  "args": ["extractors/python/extract.py"],
  "description": "stdlib-ast fact extractor for Python: function (def/async def) and class definitions"
}
```

**Protocol test** — `packages/core/src/facts/__tests__/external.test.ts` (pattern follows the existing annotation test): run `runExtractor` with `{ name:"wagui-python-ast", languages:["python"], command:"python3", args:[abs extract.py] }`, `files: [<rel fixture path>]` → then assert:

- fact names/kinds exactly as fixture dictates (e.g. class `Config` + its 2 methods as `function`s, async def present, nested fn present, `import os` NOT a fact);
- **every** `digest` equals `computeDigest(absFixturePath, startLine, endLine)` from `packages/core/src/verify/digest.ts` (the cross-check that locks the digest contract);
- ranges match `ast` semantics (decorator line excluded from `startLine`).

**Verify:** `pnpm -r test` green. Manual spot check: `echo '{"repoRoot":"spike/targets","files":["cjson"]}' | ...` is N/A (C target) — instead `cd` repo root and run the extractor directly against a scratch `.py` to eyeball stdout. **Commit:** `feat(extractors): stdlib-ast Python extractor + protocol digest cross-check`.

## Task 7 — `wg_scan` extractor path (TDD, mcp)

**Tests first** — `packages/mcp/src/__tests__/server.test.ts`:

```ts
it("wg_scan runs an external extractor and writes a FactsFile", () => {
  // args { root: <fixture py dir>, outPath: <tmp>/facts.json,
  //        extractor: { name:"py", languages:["python"], command:"python3", args:[abs extract.py] } }
  // → outPath loads via loadFacts; factCount > 0; all kinds function|class
});
it("wg_scan without extractor keeps the tree-sitter path", () => { /* existing behavior unchanged */ });
```

**Change** — `packages/mcp/src/server.ts` (`wg_scan` registered at :221):

- `inputSchema` += `outPath: z.string().min(1).optional()` and `extractor: z.object({ name: z.string().min(1), languages: z.array(z.string().min(1)).min(1), command: z.string().min(1), args: z.array(z.string()).default([]) }).optional()`.
- Handler: `if (args.extractor) return text(scanWithExtractor(args.root, { ...args.extractor, description: "" }, { ...(args.outPath ? { outPath: args.outPath } : {}) }));` else existing `scanRepo` call, now also forwarding `outPath` when present.
- `wg_coverage` inputSchema `kind: z.enum(["function", "macro"])` → `z.enum(["function", "macro", "class"])` (computeCoverage already accepts it after Task 2).
- Import `scanWithExtractor` from core.

**Verify:** `pnpm -r test` green (mcp count 13 → 15). **Commit:** `feat(mcp): wg_scan supports external extractor manifests; wg_coverage kind += class`.

## Task 8 — CLI wrapper `extract-external.ts`

`spike/scripts/extract-external.ts` (style matches `plan-mining.ts`): usage `npx tsx spike/scripts/extract-external.ts <repoRoot> --extractor <manifest.json> [--out <facts.json>] [--ext .py]`; loads manifest JSON (`JSON.parse(readFileSync)`), calls `scanWithExtractor(repoRoot, manifest, { outPath, matches: ext === ".py" ? undefined : (p) => p.endsWith(ext) })`, prints the result JSON, `exit(2)` on missing args. Export nothing.

**Verify (manual):** against Task 5/6 fixtures — `npx tsx spike/scripts/extract-external.ts packages/core/src/facts/__tests__/fixtures --extractor extractors/python/manifest.json` prints fileCount ≥ 1. **Commit:** `feat(spike): extract-external.ts CLI for scanWithExtractor`.

## Task 9 — Vendor `tabulate` + first extraction

**Change** — `spike/scripts/fetch-targets.sh`, append (pattern mirrors the cJSON section; update the header comment):

```bash
# tabulate (pure-Python portability target for 3a-3)
if [[ ! -d "$TARGETS_DIR/tabulate" ]]; then
  git clone --depth 1 https://github.com/jazzband/tabulate.git "$TARGETS_DIR/tabulate"
  echo "tabulate cloned to $TARGETS_DIR/tabulate"
else
  echo "tabulate already present, skipping clone"
fi
```

**Run:** `bash spike/scripts/fetch-targets.sh`; record `git -C spike/targets/tabulate rev-parse HEAD` for the verify-log; sanity-size: `wc -l spike/targets/tabulate/tabulate/tabulate.py spike/targets/tabulate/tests/*.py` (expect ~2–5k total; if wildly larger, PAUSE and ask owner — swap is allowed per spec).

**Extract:**

```bash
mkdir -p spike/runs/phase3/tabulate/facts
npx tsx spike/scripts/extract-external.ts spike/targets/tabulate \
  --extractor extractors/python/manifest.json \
  --out spike/runs/phase3/tabulate/facts/facts.json
```

Sanity: `jq '[.facts[].kind] | group_by(.) | map({kind: .[0], n: length})' spike/runs/phase3/tabulate/facts/facts.json` — expect `function` + `class` counts > 0, `fileCount` ≈ number of `.py` files.

**Commit:** `spike(phase3): vendor tabulate + first python-extractor facts (3a-3)`.

## Task 10 — Orchestrated mining run (iterative; per-batch commits)

Follow the `skills/wg-reverse-run/SKILL.md` playbook with the one 3a-3 substitution: **facts come from `wg_scan` with the extractor manifest** (already generated in Task 9; regenerate via the CLI wrapper if the target changes), not `scanRepo`.

1. Open store: `wg_store_open` (or `SpecStore.open`) root `spike/runs/phase3/tabulate`, **`sourceRoot` = absolute `spike/targets/tabulate`** (the `allSourcesVerified` confirm gate fails without it — 3a-2 lesson).
2. `npx tsx spike/scripts/checkpoint.ts init spike/runs/phase3/tabulate/.wagui/checkpoints/tabulate-3a3-01` (subcommand first — 3a-2 lesson); `checkpoint.ts record ... --index N` after every batch.
3. `npx tsx spike/scripts/plan-mining.ts spike/runs/phase3/tabulate --out spike/runs/phase3/tabulate/batches/plan.json` (default facts path is `<storeRoot>/facts/facts.json` ✓). Expect a small number of batches (tabulate ≈ 1–3 batches of ≤ 40).
4. Per batch NN: **read every cited range in `spike/targets/tabulate` before writing any body** (binding 3a-2 lesson); write `batches/batch-NN.json` — spec nodes `under_review`, `digest: ""`, `type: "impl-note"`, sources citing the fact's exact `file/startLine/endLine`; run `npx tsx spike/scripts/upsert-candidates.ts spike/runs/phase3/tabulate spike/targets/tabulate spike/runs/phase3/tabulate/batches/batch-NN.json --facts spike/runs/phase3/tabulate/facts/facts.json`; **verify persisted state same turn** (counts/find, never trust the CLI success line).
5. Gate: `npx tsx spike/scripts/verify-store.ts --ids ...` → citation rate must be 1.0 before presenting; failing items re-mined or quarantined to the unknown list (never dropped).
6. Pre-screen: `npx tsx spike/scripts/prescreen-report.ts --status under_review --out spike/runs/review/tabulate-batch-NN.md` → present to owner → owner decides (`wg_spec_transition` → `confirmed` by `owner-session-1`; batch confirm via the `/tmp/confirm-all.mts` pattern if given a go-ahead).
7. **Re-run `confirm-all` after any re-upsert** — upsert resets spec statuses to `under_review` (3a-2 incident).
8. Commit per batch: `spike(phase3): mine+confirm tabulate batch NN — <file> <range> (<n> specs)`.

## Task 11 — Close-out + 3a exit evidence

1. `npx tsx spike/scripts/close-run.ts spike/runs/phase3/tabulate spike/targets/tabulate --sample 20 --seed tabulate-3a3-01` → fidelity + drift + event audit; `checkpoint.ts record --index <last>`.
2. Write `spike/runs/phase3/tabulate/verify-log.md`: manifest path + `python3 --version` + tabulate commit sha; fact counts by kind; extraction + regeneration commands (`extract-external.ts` invocation); close-run numbers (fidelity, drift clean, rate 1.0); the 3a exit-criteria checklist with evidence pointers for BOTH runs (curl 3a-2 + tabulate 3a-3): end-to-end × 2, rate 1.0 × 2, drift clean × 2, interrupted-rerun (checkpoint ledger + idempotent upsert), budget ledger per run, protocol proof through `extractors/` + MCP `wg_scan`.
3. Write `spike/runs/review/tabulate-session-1.md` (session log, curl-session-1.md pattern).
4. **C-store re-verification** (spec risk mitigation "protocol generalization breaks C path"): re-run `npx tsx spike/scripts/verify-store.ts` against the sed, cJSON, and curl stores and a drift check on each — all must stay verified/clean (the kind change is additive; C facts have no `class` kinds, so coverage denominators are unchanged). Record results in the tabulate verify-log.
5. Final commit: `docs(spike): 3a-3 close-out — tabulate run, protocol proof, C-store re-verification`.
6. Finish the branch via `superpowers:finishing-a-development-branch` (owner picks merge/PR).

## Out of scope (deliberately)

- `spike/REPORT-phase3.md` and workstream 3b (dossier generator, packaging) — own plan after this one.
- Import facts / dependency edges from imports (decision 3).
- Extractors for languages beyond Python (protocol is proven; adding more is mechanical).
- Token-level budget accounting (batch/item counts are the budget unit, per spec).

## Self-review notes

- Spec requirement → task map: kind generalization TDD (1–4); denominator = definition-like (2); drift/verify correctness (4, 11.4); spec-node type mapping within enum (10.4); real non-toy manifest through `extractors/` + `wg_scan` (6, 7, 8); own verify-log (11.2); coverage-driven scope, batch ≤ 40 (10.3); budget ledger (10.2); 3a exit checklist (11.2); C-store re-verification (11.4).
- Type-widening chain is consistent: `DefinitionKind` defined once in coverage.ts, imported by backlog.ts; mcp `wg_coverage` enum widened in lockstep (Task 7) — a missed widening would surface as a vitest failure in the mcp suite.
- Riskiest integration point: digest contract between Python and Node (Task 6 cross-check test is the guard; JS `trimEnd` vs Python `rstrip()` equivalence on whitespace is covered by the fixture's trailing-whitespace line).