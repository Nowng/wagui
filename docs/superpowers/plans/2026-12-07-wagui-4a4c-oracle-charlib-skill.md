# Phase 4a–4c Implementation Plan — Equivalence Oracle Infrastructure + Characterization Framework + wg-implement Skill

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the three Phase 4 infrastructure pieces: (4a) pinned GNU sed 4.10 reference build + official testsuite harness without dejagnu + documented exclusion list, (4b) characterization record/replay framework (charlib + CLI + seeded generator), (4c) `wg-implement` skill — to serve as gates for 4d (the sed implementation, a separate plan).

**Architecture:** shell tools go in `implementations/sed/tools/` (the build and harness recipes were already validated in the spike); charlib goes in `packages/core/src/charlib/` (pure deterministic, no LLM); record wraps the candidate sed with a PATH shim that passes through and records every invocation (including file-argument snapshots) as a self-contained JSONL corpus; `scripts/characterize.ts` wires record/generate/replay/report together.

**Tech Stack:** bash, node ≥ 22 (pure `.mjs`, no new dependencies), packages/core TypeScript ESM (vitest), `npx tsx` for the root CLI.

**Spec:** `docs/superpowers/specs/2026-12-07-wagui-phase4-design.md` (§2 workstreams 4a/4b/4c, §3 oracle decisions, §4 charlib, §6 skill, §8 R1–R5)
**Scope split (writing-plans scope check):** this plan covers only 4a+4b+4c (independently testable and deliverable); 4d (the sed body itself, including the POSIX regex engine phase subdivision) and 4e+4f (equivalence report registration + CI) each get their own plan — 4d's phase gates depend on the actual harness/charlib numbers produced by this plan, and writing them down now would be guesswork.

## Global Constraints

- packages/core stays deterministic, no LLM (design D5 lineage): charlib uses only node built-ins (`node:crypto`, `node:fs`); the generator uses a seeded PRNG (mulberry32), `Math.random` strictly forbidden.
- packages/core is ESM + TS strict; internal imports always carry the `.js` suffix; tests use vitest; **no new runtime dependencies**.
- `spike/targets/sed/` is a read-only source tree (and excluded from git by `.gitignore`'s `spike/targets/` — not in git): never modify it; build artifacts always go to `implementations/sed/.reference/` (must be added to `.gitignore`).
- Already closed Phase 3 stores/runs (spike/runs/phase1..3) are read-only; do not touch.
- Corpus recording must be byte-safe: stdin/stdout/stderr/file contents are always stored base64-encoded in the JSONL.
- Every number written into the repo must come from actual command output (evidence before assertions); never fabricate metrics.
- Repo gates: `cd packages/core && pnpm test` (vitest); full root run `pnpm -r test` (currently 149 = core 133 + mcp 16, must only grow, never shrink). `pnpm -C` has a bug with root scripts — always cd into the directory before running.
- Root `.ts` CLI convention: `npx tsx scripts/xxx.ts`, importing `../packages/core/src/index.js` (following the spike/scripts pattern).
- Commit style: conventional commits, scope `phase4` (e.g. `feat(phase4): ...`).

## Review Focus

(Inputs/states implied by the spec but lightly touched by each task's tests — the ones most likely to bite; each line is pinned with a test in its owning task)

1. **Harness misclassification**: scripts with nonzero exit but no framework marker must be judged `fail`, not `error` — Task 2 pins this with spike-measured ground truth (on reference 4.10, backref-anchor.sh=pass, 8bit.sh=fail).
2. **Shim stdin deadlock**: large-volume piped stdin passing through the record shim must not deadlock — Task 5 pins a 1 MiB stdin test.
3. **Binary fidelity**: after base64 encoding, NUL/high-byte bytes must round-trip losslessly through the corpus JSONL — Task 4 pins a round-trip test.
4. **Replay path staleness**: file arguments from record time must be reconstructed from snapshots in a tmp directory before running the candidate; stale absolute paths must not linger — Task 6 pins a staleness test.
5. **Generator nondeterminism**: the same seed+cap+vocabulary must produce a byte-identical corpus — Task 7 pins a double-run comparison.

---

### Task 1: build-reference.sh — pinned GNU sed 4.10 reference build (4a)

**Files:**
- Create: `implementations/sed/tools/build-reference.sh`
- Modify: `.gitignore` (add `implementations/sed/.reference/` and `implementations/sed/tests/corpus/`)

**Interfaces:**
- Produces (Tasks 2/3/6/8 depend on):
  - binary: `implementations/sed/.reference/build/sed/sed`
  - fingerprint: `implementations/sed/.reference/fingerprint.json` = `{ sedVersion: string, sourceTree: string(absolute path), configureFlags: string[], builtAt: string(ISO), gcc: string, binarySha256: string }`
  - CLI: `bash implementations/sed/tools/build-reference.sh [--source DIR] [--force]`; `--source` defaults to `<repo-root>/spike/targets/sed`. Idempotent: if the binary exists and the fingerprint content matches reality → print `up to date, skipping (use --force)` and exit 0; `--force` or a missing/corrupt fingerprint → rebuild.
- Consumes: nothing (earliest tool task in the repo).

- [x] **Step 1: write the script**

Bash. Build recipe = the two-step VPATH validated in the spike:
```bash
mkdir -p "$OUT" && cd "$OUT" && "$REPO/spike/targets/sed/configure" --quiet && make -j"$(nproc)"
```
After the build, write the fingerprint: `sedVersion` from the first line of `"$OUT/sed/sed" --version`; `gcc` from the first line of `gcc --version`; `configureFlags: ["--quiet"]`; `binarySha256` via `sha256sum`; `builtAt` via `date -u +%FT%TZ`. Assemble the JSON with `node -e` (node is guaranteed in the repo) or a here-doc to ensure validity. Error path: configure/make failure → print a stderr message, exit 1.

- [x] **Step 2: add two .gitignore lines**

`implementations/sed/.reference/` and `implementations/sed/tests/corpus/`.

- [x] **Step 3: verify the build**

Run: `bash implementations/sed/tools/build-reference.sh`
Expected: exit 0; `implementations/sed/.reference/build/sed/sed --version` output contains `(GNU sed) 4.10`; `fingerprint.json` parses via `node -e 'JSON.parse(require("fs").readFileSync(...))'` and `sedVersion` is non-empty.

- [x] **Step 4: verify idempotency**

Run: `bash implementations/sed/tools/build-reference.sh` (second time)
Expected: prints `up to date, skipping (use --force)`, exit 0, binary mtime unchanged.

- [x] **Step 5: Commit**

```bash
git add implementations/sed/tools/build-reference.sh .gitignore
git commit -m "feat(phase4): 4a build-reference.sh — pinned GNU sed 4.10 VPATH build + fingerprint"
```

---

### Task 2: run-testsuite.sh — official testsuite harness without dejagnu (4a)

**Files:**
- Create: `implementations/sed/tools/run-testsuite.sh`

**Interfaces:**
- Consumes: Task 1's binary path convention; the sed source tree (`--source`, default same as Task 1).
- CLI: `bash implementations/sed/tools/run-testsuite.sh --binary PATH [--source DIR] [--json OUT] [--filter PATTERNS] [--timeout SEC]`; `--timeout` defaults to 30. `--filter` = comma-separated pattern list (e.g. `backref-anchor.sh,8bit.sh`); matching semantics = bash `[[ $name == $pat ]]` (supports `*` globs; **no brace alternation** — bash patterns do not expand `{a,b}`).
- Per-script execution recipe (spike-validated, copy exactly, do not change): one `mktemp -d` isolated cwd per script; environment variable `srcdir=<SOURCE>`; a PATH shim directory prepended containing a symlink `sed → --binary target`; run `timeout <SEC> sh <SOURCE>/testsuite/<name>.sh`.
- Classification rules: exit 0 = `pass`; 77 = `skip`; 99 = `error`; other nonzero = `fail`; output containing `set-up failure` → reclassify as `error` (overrides fail); timeout (exit 124) → `error`.
- Produces (Task 3, Task 6, the 4c skill, and future CI depend on): JSON (printed to stdout and written to `--json` file):
```json
{ "binary": "...", "sedVersion": "...", "sourceTree": "...", "startedAt": "ISO", "timeout": 30,
  "total": 75, "pass": 0, "fail": 0, "error": 0, "skipped": 0, "excluded": 0,
  "passRate": 0.0, "failures": [], "errors": [], "skippedList": [],
  "perScript": [ { "name": "...", "classification": "pass|fail|error|skip", "exitCode": 0, "durationMs": 0, "outputTail": "only for fail/error, last 400 characters" } ] }
```
`perScript` sorted by name; `passRate = pass / (total - excluded - skipped)` (excluded is always 0 in this task; Task 3 adds exclusion support); when the denominator is 0, passRate = 0.

- [x] **Step 1: write the script**

Bash. Enumerate `<SOURCE>/testsuite/*.sh`; for each: create a tmp cwd, run, record exit/duration, capture the output tail; at the end assemble the JSON with an embedded `node -e` (reading a temp file of per-script results) — tail characters escaped via `JSON.stringify`, never build strings manually. `trap` cleans up tmp.

- [x] **Step 2: classification smoke (Review Focus #1)**

Run: `bash implementations/sed/tools/run-testsuite.sh --binary implementations/sed/.reference/build/sed/sed --filter 'backref-anchor.sh,8bit.sh' --json /tmp/t2-smoke.json`
Expected: backref-anchor.sh = `pass`, 8bit.sh = `fail` (spike ground truth measured on 4.10); `pass+fail+error+skipped = total`.

- [x] **Step 3: determinism**

Run: same as Step 2 again
Expected: the two runs' perScript classifications are identical.

- [x] **Step 4: Commit**

```bash
git add implementations/sed/tools/run-testsuite.sh
git commit -m "feat(phase4): 4a run-testsuite.sh — dejagnu-free GNU sed testsuite harness with JSON report"
```

---

### Task 3: full measurement + exclusions.json (4a)

**Files:**
- Create: `implementations/sed/tools/exclusions.json`, `implementations/sed/tests/baseline-draft.json`, `spike/runs/phase4/4a-measurement.md`, `spike/runs/phase4/4a-full-run-reference.json`, `spike/runs/phase4/4a-full-run-system.json`
- Modify: `implementations/sed/tools/run-testsuite.sh` (add `--exclusions FILE`: matching scripts count as `excluded`, are kept out of failures, and are subtracted from the `passRate` denominator; also output `excludedButPassed: []` — listed when an excluded script actually runs and passes, to guard against exclusion-list drift)

**Interfaces:**
- Consumes: Task 1 binary, Task 2 harness.
- Produces (for 4e baseline registration, 4d gates, 4c skill references):
  - `exclusions.json` = `{ "version": 1, "status": "draft-pending-owner-confirmation", "entries": [ { "script": "NAME.sh", "reason": string, "evidence": { "reference": "pass|fail|error|skip", "system": "pass|fail|error|skip" } } ] }`
  - Two full-run harness JSONs (schema same as Task 2).
  - `passRateExcluded` (the pre-registration number in the measurement report) = `pass / (total - excluded - skipped)`.
  - `implementations/sed/tests/baseline-draft.json` (the baseline JSON delivered by design §2 4a; registered at 4e) = `{ "status": "unregistered", "registeredAt": null, "threshold": null, "note": "draft measured values only; registration + threshold owner-set at 4e (design §3.3)", "measurements": { "reference": { <totals fields from 4a-full-run-reference.json> }, "system": { <same> } }, "exclusionsRef": "tools/exclusions.json" }`.

- [x] **Step 1: reference full run**

Run: `bash implementations/sed/tools/run-testsuite.sh --binary implementations/sed/.reference/build/sed/sed --json spike/runs/phase4/4a-full-run-reference.json`
Expected: exit 0; total=75; totals self-consistent. Record the actual numbers.

- [x] **Step 2: system sed comparison (environment-dependence evidence)**

Run: `bash implementations/sed/tools/run-testsuite.sh --binary /usr/bin/sed --json spike/runs/phase4/4a-full-run-system.json`
Expected: exit 0. Note: system sed 4.9 may show version-related errors against the newer source-tree testsuite — record as-is, no sugarcoating.

- [x] **Step 3: build exclusions.json**

Rules (written into script comments): scripts that **fail on both binaries** (fail or error, including timeout-error) → environment-dependent exclusion candidates, each entry carrying both classifications as evidence; scripts that fail only on system but pass on reference are **not excluded** (that is version behavior; keep them as failures). If no candidates, `entries: []`.

- [x] **Step 4: implement `--exclusions` and verify**

Run: `bash implementations/sed/tools/run-testsuite.sh --binary implementations/sed/.reference/build/sed/sed --exclusions implementations/sed/tools/exclusions.json --json /tmp/t3.json`
Expected: `excluded` = number of entries; `excludedButPassed` empty (unless a script passes on reference — if entries is nonempty and a script is reference=pass it should never have been on the list; Step 3's rule already prevents that).

- [x] **Step 5: write baseline-draft.json** (totals copied from the Step 1/2 JSONs; status always `unregistered`).

- [x] **Step 6: write 4a-measurement.md**

Contents: comparison table of both full-run totals, per-entry reason+evidence for the exclusion list, `passRateExcluded`, and a note that "the registration baseline is confirmed by the owner at 4e (design §3.3); this document is a draft measurement". All numbers copied directly from the Step 1/2 JSONs.

- [x] **Step 7: Commit**

```bash
git add implementations/sed/tools/exclusions.json implementations/sed/tools/run-testsuite.sh implementations/sed/tests/baseline-draft.json spike/runs/phase4/
git commit -m "feat(phase4): 4a full testsuite measurement + documented exclusions + baseline draft (pending owner)"
```

---

### Task 4: charlib core — types / corpus IO / diff (4b, pure functions)

**Files:**
- Create: `packages/core/src/charlib/index.ts`
- Test: `packages/core/src/charlib/__tests__/charlib.test.ts`
- Modify: `packages/core/src/index.ts` (add `export * from "./charlib/index.js";`)

**Interfaces (Tasks 5/6/7 depend on these; names and types are pinned):**
```ts
export type CharFile = { origPath: string; content: string };   // content = base64
export type CharRecord = {
  id: string;                       // makeRecordId(argv, stdin, files)
  argv: string[];                   // sed arguments, excluding the program name
  stdin: string;                    // base64
  exitCode: number;
  stdout: string;                   // base64
  stderr: string;                   // base64
  files: CharFile[];                // input file snapshots at record time
  source: "testsuite" | "generated";
  recordedAt: string;               // ISO 8601 UTC
};
export type Actual = { exitCode: number; stdout: string; stderr: string; spawnError?: string };
export type ReplayOutcome = { id: string; kind: "match" | "stdout" | "stderr" | "exit" | "spawn"; detail?: { expected?: string; actual?: string } };
export function makeRecordId(argv: string[], stdin: string, files: CharFile[]): string;
  // sha256 hex of JSON.stringify({ argv, stdin, files: files sorted by origPath })
export function readCorpus(path: string): CharRecord[];
  // JSONL; blank lines skipped; corrupt line throws Error with 1-based line number in the message
export function writeCorpus(records: CharRecord[], path: string): void;
  // one record per line, fixed key order (id, argv, stdin, exitCode, stdout, stderr, files, source, recordedAt)
export function diffOutcome(rec: CharRecord, actual: Actual): ReplayOutcome;
  // pure function; comparison order spawnError → exit → stdout → stderr (base64 string equality counts as match), returns the first divergence
```

- [x] **Step 1: write failing tests** (vitest)

Test list (one `it` each):
1. `makeRecordId`: same input → same id; different argv order → different id; different files order (identical after origPath sort) → same id.
2. `writeCorpus`→`readCorpus` round-trip: a record containing NUL bytes (base64 of `Buffer.from([0,1,255])`) is read back unchanged (Review Focus #3).
3. `readCorpus` throws on a corrupt line and the message contains the line number.
4. `diffOutcome` five kinds: all identical = match; stdout differs = stdout; stderr differs = stderr; exitCode differs = exit; spawnError = spawn; divergence priority spawn>exit>stdout>stderr (construct multi-divergence input to verify).

Run: `cd packages/core && npx vitest run src/charlib/__tests__/charlib.test.ts`
Expected: FAIL (module does not exist).

- [x] **Step 2: implement `packages/core/src/charlib/index.ts`**

Use only `node:crypto` (createHash) and `node:fs`. ESM, `.js`-suffix imports (none needed if this file has no internal imports).

- [x] **Step 3: tests pass + wiring**

Run: `cd packages/core && npx vitest run src/charlib/__tests__/charlib.test.ts` → Expected: PASS.
Modify `packages/core/src/index.ts` to add the export line; then run `cd packages/core && pnpm test` → Expected: all green (133 + new tests).

- [x] **Step 4: Commit**

```bash
git add packages/core/src/charlib packages/core/src/index.ts
git commit -m "feat(phase4): 4b charlib — CharRecord corpus types, JSONL IO, deterministic diff"
```

---

### Task 5: record-shim.mjs — recording passthrough shim (4b)

**Files:**
- Create: `implementations/sed/tools/record-shim.mjs` (pure node, no dependencies, no TS)

**Interfaces:**
- Consumes: nothing (standalone; record format = all CharRecord fields from Task 4, id computed with the same sha256 recipe, `source` fixed to `"testsuite"`, `recordedAt` taken at current UTC).
- CLI: `node record-shim.mjs --real BINARY --log CORPUS.jsonl -- <args...>`
  - Behavior: read stdin to end → spawn BINARY (same args, same stdin, same cwd) → capture stdout/stderr/exit → for arguments that "exist and are regular files, and are not the value of `-e`/`-f`/`--expression`/`--file`", take a content snapshot (base64; origPath = argument verbatim) → append one CharRecord JSONL line → write the captured stdout/stderr back to its own stdout/stderr verbatim → exit with BINARY's exit code.
  - Snapshot cap 4 MiB: above that, the file is not added to files (the record is still written) and one line `snapshot skipped (size): <path>` is printed to stderr.
- Mounted by Task 6 into the harness's PATH shim as a wrapper.

- [x] **Step 1: write the shim**

- [x] **Step 2: basic passthrough + recording test**

```bash
mkdir -p /tmp/t5 && printf 'hello\n' > /tmp/t5/in.txt
printf 'hello\n' | node implementations/sed/tools/record-shim.mjs --real /bin/cat --log /tmp/t5/corpus.jsonl -- in.txt > /tmp/t5/out.txt
```
Expected: out.txt = `hello\n` (passthrough correct); corpus.jsonl one line, `files[0].origPath === "in.txt"`, content is base64 of `hello\n`, exitCode 0.

- [x] **Step 3: large stdin does not deadlock (Review Focus #2)**

Run: `head -c 1048576 /dev/urandom | node .../record-shim.mjs --real /bin/cat --log /tmp/t5/corpus.jsonl | wc -c`
Expected: output 1048576, exits normally (no hang).

- [x] **Step 4: -e value exclusion test**

```bash
printf 'x' > /tmp/t5/prog
node implementations/sed/tools/record-shim.mjs --real /bin/echo --log /tmp/t5/corpus.jsonl -- -e /tmp/t5/prog
```
Expected: echo prints `/tmp/t5/prog`; the latest corpus record has `files` = `[]` (the `-e` value was skipped).

- [x] **Step 5: Commit**

```bash
git add implementations/sed/tools/record-shim.mjs
git commit -m "feat(phase4): 4b record-shim — passthrough sed wrapper recording invocation corpus"
```

---

### Task 6: characterize.ts CLI — record / replay / report (4b)

**Files:**
- Create: `scripts/characterize.ts` (root; `npx tsx scripts/characterize.ts ...`, importing `../packages/core/src/index.js`)

**Interfaces:**
- Consumes: charlib (Task 4), run-testsuite.sh (Task 2, needs its `--filter` for fast e2e), record-shim.mjs (Task 5), generate (Task 7's `generateCases` — this task wires record/replay/report only; the generate subcommand lands in Task 7).
- Produces subcommands (exit codes: 0 success; 2 usage error; replay with mismatch = 1, report still produced):
  - `record --binary B --corpus OUT [--source-tree DIR] [--timeout SEC] [--filter GLOB]`: create a tmp shim directory, write the wrapper executable `sed` = `#!/bin/sh` + `exec node <repo>/implementations/sed/tools/record-shim.mjs --real B --log OUT -- "$@"` (chmod +x); run `run-testsuite.sh --binary <wrapper>`; at the end verify with `readCorpus(OUT)` and print the record count.
  - `replay --corpus IN --binary B [--out REPORT.json]`: per record — fresh tmp directory, write files under safe flat names (origPath→new-path mapping table), replace origPaths appearing in argv with the new paths, spawn B (argv, cwd=tmp, stdin=decode(record.stdin)), `diffOutcome`; JSON = `{ binary, corpus, startedAt, total, matched, mismatch, mismatches: [{id, kind, detail}], perKindCounts: {...} }`.
  - `report --replay REPORT.json [--out MD]`: markdown (E3 format basis): totals, perKind table, first 20 mismatch details (id/kind/expected vs actual, first 200 chars).
- Review Focus #4 (replay path staleness) is pinned by this task's Step 3.

- [x] **Step 1: implement the three subcommands** (argument parsing follows the spike/scripts manual-parse convention; no new dependencies)

- [x] **Step 2: record e2e**

Run: `npx tsx scripts/characterize.ts record --binary implementations/sed/.reference/build/sed/sed --corpus /tmp/t6-corpus.jsonl --source-tree spike/targets/sed --timeout 30 --filter 'backref-anchor.sh,bsd-wrapper.sh'`
Expected: exit 0; corpus record count > 0; every record parses with readCorpus.

- [x] **Step 3: replay against itself + staleness (Review Focus #4)**

Run: `npx tsx scripts/characterize.ts replay --corpus /tmp/t6-corpus.jsonl --binary implementations/sed/.reference/build/sed/sed --out /tmp/t6-report.json`
Expected: exit 0 (self-replay all match); report `matched === total`.
Staleness pin: hand-craft one corpus record — `files: [{origPath: "in.txt", content: base64("xx")}]`, `argv: ["s/x/y/", "in.txt"]`, `stdout: base64("yy\n")`, exitCode 0; replay with `--binary /bin/true` → the candidate reads the **snapshot-reconstructed in.txt** (content xx), not any stale absolute path; `/bin/true` produces exit 0/empty stdout → kind=`stdout` (if argv contained a nonexistent file sed would error first, so `/bin/true` guarantees reaching the stdout divergence). Report mismatches[0].kind === "stdout".

- [x] **Step 4: mismatch exit code**

Run: same as Step 3 but `--binary /bin/true` (against the real corpus from Step 2)
Expected: exit 1; report.json produced with nonempty perKindCounts.

- [x] **Step 5: report subcommand**

Run: `npx tsx scripts/characterize.ts report --replay /tmp/t6-report.json --out /tmp/t6-report.md`
Expected: markdown contains the totals table and a mismatches section.

- [x] **Step 6: Commit**

```bash
git add scripts/characterize.ts
git commit -m "feat(phase4): 4b characterize CLI — record (shim+harness), replay (snapshot materialization), report"
```

---

### Task 7: bounded generator — seeded corpus from the spec store (4b second layer)

**Files:**
- Create: `packages/core/src/charlib/generate.ts`, `packages/core/src/charlib/__tests__/generate.test.ts`
- Modify: `packages/core/src/charlib/index.ts` (re-export), `scripts/characterize.ts` (add the `generate` subcommand)

**Interfaces:**
- Consumes: Task 4 CharRecord types and `makeRecordId`; the sed store (read-only) `spike/runs/phase1/sed/specs/` (markdown of 203 confirmed specs).
- Produces:
```ts
export type GenOptions = { seed: number; max: number };
export function extractVocabulary(specsDir: string): { regexes: string[]; flags: string[] };
  // read all *.md under specsDir (recursively), extract sed script fragments s<sep>X<sep>Y<sep>flags (sep ∈ / # @ %) with a regex
  // and the flags character set; dedupe, sort lexicographically (deterministic)
export function generateCases(vocab: { regexes: string[]; flags: string[] }, opts: GenOptions): { argv: string[]; stdin: string }[];
  // mulberry32(seed) shuffle-and-sample; each case = argv [script], stdin one line (from a fixed sample pool, see step description); total ≤ opts.max; deterministic
export function buildCorpus(specsDir: string, opts: GenOptions, binary: string): Promise<CharRecord[]>;
  // generateCases → spawn the binary recordInvocation-style per case → CharRecord[] (source "generated"); called by the CLI
```
- CLI: `generate --store DIR --corpus OUT [--binary B] [--max 5000] [--seed 42]` (defaults: store=`spike/runs/phase1/sed/specs`, seed=42, max=5000; with `--binary` spawn and record into a full corpus, without it just print the number of records to be generated — recording must run against the reference build; the caller supplies the path).

- [x] **Step 1: write failing tests**

1. `extractVocabulary` against a fixture directory (`__tests__/fixtures/specs/` holding two fake spec md files containing `s/x/y/g`, `s#a#b#`, backquoted sed fragments) → extracts the expected regexes/flags, and two calls give identical results.
2. `generateCases` with the same seed+max+vocab → deep equality (Review Focus #5); different seed → different order (likely; if it cannot be pinned reliably, pin only "same seed identical" + "max constraint").
3. `generateCases` output length ≤ max.
4. Sample-pool determinism: stdin lines come from a hardcoded constant pool (≥8 lines, including a blank line and a line with regex characters), no environment reads.

- [x] **Step 2: implement generate.ts** (mulberry32 hardcoded in the file; spawn via `node:child_process`)

- [x] **Step 3: tests pass + export wiring + CLI subcommand**

Run: `cd packages/core && npx vitest run src/charlib/__tests__/generate.test.ts` → PASS; `cd packages/core && pnpm test` → all green.

- [x] **Step 4: real-store smoke**

Run: `npx tsx scripts/characterize.ts generate --store spike/runs/phase1/sed/specs --corpus /tmp/t7.jsonl --binary implementations/sed/.reference/build/sed/sed --max 200`
Expected: exit 0; corpus ≤ 200 records, source all `"generated"`, parseable by readCorpus. Run again into /tmp/t7b.jsonl; every record's fields identical except `recordedAt`/`id` (id contains no time, so should be fully equal; if ids are all equal, diff the two files directly).

- [x] **Step 5: Commit**

```bash
git add packages/core/src/charlib scripts/characterize.ts
git commit -m "feat(phase4): 4b bounded seeded corpus generator from sed spec store"
```

---

### Task 8: wg-implement skill (4c)

**Files:**
- Create: `skills/wg-implement/SKILL.md`

**Interfaces:**
- Consumes (referenced in the skill text; paths must actually exist): `implementations/sed/tools/run-testsuite.sh`, `scripts/characterize.ts`, `packages/core/src/run/ledger.ts`, `spike/scripts/checkpoint.ts` (CLI precedent).
- Produces: the fifth skill; the 4d plan's executor follows it.

Structure aligned with `skills/wg-spec/SKILL.md` (frontmatter `name: wg-implement` + description; numbered Playbook steps; Rules iron-rules section):

1. **Prerequisites**: run directory, store path, phase list (from the 4d plan), reference binary built (Task 1 script).
2. **Iron rules**: spec writes only via the store API, never edit specs/ directly; contradiction → `under_review` + event log, **never silently work around**; core deterministic lineage (LLM only at the skill layer); at the end of each phase run gates: `cd packages/core && pnpm test` + harness subset (`run-testsuite.sh --filter`) + charlib replay subset (`characterize.ts replay`).
3. **Phase failure procedure**: if the failure cause is a spec problem (contradiction/gap/ambiguity) → write back to the store (under_review + event), mark the phase blocked, do not bypass; a pure implementation bug → fix + rerun gates.
4. **Tracking**: one gate report section per phase; use the ledger (`packages/core/src/run/ledger.ts` API; CLI precedent `spike/scripts/checkpoint.ts`).
5. **Artifacts**: at run end commit `implementations/sed/tests/harness-report.json` + equivalence report (generated at 4e).

- [x] **Step 1: write SKILL.md** (following the five sections above; iron rules verbatim-aligned with design §6)

- [x] **Step 2: verify referenced paths**

Run: `for p in implementations/sed/tools/run-testsuite.sh scripts/characterize.ts packages/core/src/run/ledger.ts spike/scripts/checkpoint.ts; do test -f "$p" && echo OK "$p"; done`
Expected: four OK lines. Frontmatter has name+description (same format as wg-spec; compare by hand).

- [x] **Step 3: Commit**

```bash
git add skills/wg-implement/SKILL.md
git commit -m "feat(phase4): 4c wg-implement skill — spec-driven implementation playbook with oracle gates"
```

---

### Task 9: integration smoke + full-verification receipt

**Files:**
- Create: `spike/runs/phase4/4a4c-smoke.md` (evidence file)

- [x] **Step 1: one end-to-end round** (everything actually executed, numbers recorded in the file)

1. `bash implementations/sed/tools/build-reference.sh` (idempotent path)
2. `bash implementations/sed/tools/run-testsuite.sh --binary implementations/sed/.reference/build/sed/sed --exclusions implementations/sed/tools/exclusions.json --json /tmp/smoke-harness.json`
3. `npx tsx scripts/characterize.ts record --binary implementations/sed/.reference/build/sed/sed --corpus implementations/sed/tests/corpus/smoke.jsonl --source-tree spike/targets/sed --timeout 30 --filter 'backref-anchor.sh,bsd-wrapper.sh'`
4. `npx tsx scripts/characterize.ts replay --corpus implementations/sed/tests/corpus/smoke.jsonl --binary implementations/sed/.reference/build/sed/sed --out /tmp/smoke-replay.json` → matched === total
5. `npx tsx scripts/characterize.ts generate --store spike/runs/phase1/sed/specs --corpus implementations/sed/tests/corpus/smoke-gen.jsonl --binary implementations/sed/.reference/build/sed/sed --max 100` → replay against the same binary all match
6. `pnpm -r test` → 149 + additions all green; `cd packages/core && npx tsc --noEmit` → no errors

- [x] **Step 2: write 4a4c-smoke.md**: summary of the six steps' actual output (numbers copied from execution results), date, executor.

- [x] **Step 3: Commit**

```bash
git add spike/runs/phase4/4a4c-smoke.md
git commit -m "docs(phase4): 4a-4c integration smoke evidence"
```

---

## After completion (boundary of this plan)

Delivery = 4a/4b/4c usable. Next steps (**not in this plan**, each gets its own plan):
- **4d plan**: the sed TypeScript body — POSIX regex engine first phase (gate: regex-family corpus fully passing), script parse/execution model, command set (grouped by store impl specs), CLI I/O; each phase driven by the wg-implement skill. First decide whether `implementations/sed` joins the pnpm workspace (design R5 leans toward yes).
- **4e+4f plan**: equivalence report + baseline registration (owner sets thresholds and confirms the exclusion list) + `.github/workflows/ci.yml` (including reference source acquisition — spike/targets/ is not in git, CI must fetch it itself).