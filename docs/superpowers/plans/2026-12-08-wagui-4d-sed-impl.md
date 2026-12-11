# Plan: 4d — sed TS Implementation Bulk

> **Status: COMPLETE** — checkbox tracking was only partially maintained (31 of 89 boxes checked); the ledger is the authoritative record. Evidence: `spike/runs/phase4/4d-sed/ledger.json` shows all 12 batches recorded (130 specs confirmed, 0 rejected); T11 testsuite results and T12 mapping audit reports in `implementations/sed/` (`T11-TESTSUITE-RESULTS.md`, `T12-MAPPING-AUDIT.md`).

> **For agentic workers:** Execute using `superpowers:subagent-driven-development` (or `superpowers:executing-plans` for native inline execution). Each task's phase gates are driven by the `skills/wg-implement/SKILL.md` playbook: read confirmed specs → implement citing source → run gates → record ledger with evidence → commit. **Never guess where a spec is wrong or silent — follow the wg-implement failure procedure (under_review + blocked).**

**Goal:** Implement GNU sed 4.10's functional surface in TypeScript (`implementations/sed/`, package `@wagui/sed`) driven by the 203 confirmed specs in `spike/runs/phase1/sed/specs/`, gated by the Phase 4 oracle infrastructure (reference-binary differential tests, official testsuite harness, charlib record/replay corpus).

**Architecture:** Layered: byte buffer core → POSIX regex engine (parser → leftmost-longest matcher → substitution) → script compiler → executor → CLI/file layer. Every module mirrors a C-function group from the store specs; cited source at `spike/targets/sed/sed/*.c` is the ground truth to re-read per spec. The reference binary at `implementations/sed/.reference/build/sed/sed` (GNU sed 4.10) is the read-only oracle.

**Tech Stack:** TypeScript 5.5+, Node 22 (sync fs APIs), vitest, tsx, pnpm workspace (`@wagui/sed` + `@wagui/core` dep for `extractVocabulary`/`STDIN_SAMPLE_POOL`). No runtime deps.

**Spec:** `docs/superpowers/specs/2026-12-07-wagui-phase4-design.md` §5 (4d scope, R1 risk, phase order), §3.3 (exclusion flow), §9 (not-doing). Store: `spike/runs/phase1/sed/specs/` (197 impl/ + 6 design/, all `status: confirmed`).

---

## Global Constraints

- **G1 (suite):** from repo root `pnpm -r build && pnpm -r test` — fully green (core, mcp, sed) after every task.
- **G2 (harness):** `implementations/sed/tools/run-testsuite.sh --binary implementations/sed/bin/sed --exclusions implementations/sed/tools/exclusions.json --timeout 120 --filter '<families>'` — scripts in the task's family green or dispositioned per Triage Rules. Applies from T4 on (T1–T3: unit tests + G1 only; the binary cannot run scripts yet).
- **G3 (replay):** `npx tsx scripts/characterize.ts replay --corpus implementations/sed/tests/corpus/<c>.jsonl --binary implementations/sed/bin/sed` — exit 0 (full match). Applies from T7 on.
- **Locale stance:** default C-locale byte semantics; UTF-8-aware paths (mbcs, `y///`, normalize-text MBRLEN) activate only when the environment locale requests multibyte, mirroring GNU setlocale behavior. Do NOT hardcode UTF-8. Locale-requiring testsuite scripts skip identically for reference and candidate (fair denominator).
- **Byte fidelity:** work in `Uint8Array`; NUL and invalid UTF-8 bytes must survive intact. Never convert to JS strings for pattern space.
- **Sync CLI:** `run(argv): number` uses sync fs APIs so exit codes and output ordering are deterministic under the harness.
- **Spec iron rule:** if a spec is wrong or silent on behavior the testsuite demands, that is a spec problem → transition spec to `under_review` via store API, record event, stop and report blocked. Never work around it.
- **Reference binary is read-only oracle.** Never modify `spike/targets/sed/` or `.reference/`.
- **Ledger discipline:** one `checkpoint.ts record` per task with gate evidence; a task without its ledger record did not happen. Gates green ⇒ `--verified true --decided confirmed`; blocked ⇒ `--verified false --decided pending` + under_review ids in note.

## Review Focus (reviewer checks these first)

1. NUL / invalid-UTF-8 byte fidelity (owning tasks: T2, T4).
2. Missing trailing newline: GNU inserts the delimiter before the NEXT output (`execute.output-missing-newline` body); final-line behavior per `execute.closedown`. Pin via oracle probe `printf 'a' | <ref> 's/a/b/' | od -An -c` (T6).
3. Leftmost-longest vs JS leftmost-first: `echo ab | sed 's/\(a\|ab\)/X/'` → POSIX `X` (longest match), JS `Xb` (first alternative). (T4.)
4. Error format `sed: -e expression #1, char N: <msg>` and exit code 4 for usage errors. (T9; gated by compile-errors.sh / regex-errors.sh.)
5. Empty pattern `//` reuses the last regex; `no previous regular expression` bad_prog when none. (T4/T6.)

---

## File Structure

```
implementations/sed/
├── package.json              # @wagui/sed (T1)
├── tsconfig.json             # dev, noEmit (T1)
├── tsconfig.build.json       # emit → dist/, excludes src/__tests__ (T1)
├── bin/sed                   # #!/usr/bin/env node launcher, executable (T1)
├── src/
│   ├── index.ts              # public re-exports (T1)
│   ├── version.ts            # VERSION, versionLine() (T1)
│   ├── cli.ts                # run(argv): number — flags, file loop, exit codes (T1 stub → T9/T10)
│   ├── buffer.ts             # ByteBuf + line/buffer ops (T2)
│   ├── mbcs.ts               # initializeMbcs, isMbChar (T2)
│   ├── regex/
│   │   ├── ast.ts            # RegexNode union, RegexError (T3)
│   │   ├── parse.ts          # parseRegex (T3)
│   │   └── match.ts          # searchRegex/matchAt/substitute (T4; T7 extends)
│   ├── script/
│   │   ├── ast.ts            # Program/Command/Address, CompileError (T5)
│   │   └── compile.ts        # compileScript/compileFile (T5)
│   ├── execute.ts            # runProgram, Io, cycle loop, control commands (T6; T7/T10 extend)
│   ├── subst.ts              # replacement expansion + y/// translate (T7)
│   ├── debug.ts              # --debug trace printer (T8)
│   └── files.ts              # multi-file loop, -i backup, cleanup registry, r/w (T10)
├── src/__tests__/            # vitest *.test.ts per module
├── tests/                    # corpus/ (gitignored, regenerate), harness-report.json (T11, committed), baseline.json (4e)
└── tools/                    # existing: build-reference.sh, run-testsuite.sh, exclusions.json, record-shim.mjs
```

## Phase → Spec Mapping

| Task | Spec group | Representative ids | Count |
|---|---|---|---|
| T2 | utils buffer core + execute line ops + mbcs + panic | utils.init-buffer/get-buffer/add-buffer/size-buffer/free-buffer, design utils.add1-buffer, execute.resize-line/line-init/line-reset/line-copy/line-exchange/line-append/str-append/str-append-modified, mbcs.initialize-mbcs/is-mb-char, utils.panic | ~19 |
| T3 | regexp compile + text normalization | regexp.compile-regex/compile-regex-1/dfaerror, compile.match-slash/inchar/savchar/normalize-text/bad-prog/bad-prog-notranslate/snarf-char-class, macro-bracket-constants, design regexp.dfawarn | ~14 |
| T4 | regex matching | regexp.match-regex/release-regex | 2 |
| T5 | script compilation | compile-program/string/file/address, next-cmd-entry, finish-program, check-final-program, setup-label, read-label, release-label, read-text, read-end-of-cmd, in-integer, in-nonblank, add-then-next, convert-number, cleanup-program-filenames, rewind-read-files, get-openfile, read-filename, setup-replacement, new-replacement, mark-subst-opts | ~23 |
| T6 | executor core + control commands | execute-program, reset-addresses, match-address-p, match-an-address-p, test-eof, read-pattern-space, read-file-line, output-line, output-missing-newline, flush-output, closedown, dump-append-queue, next-append-slot, release-append-queue + p P d D q n N b t T = x h H g G a i c | ~20 |
| T7 | substitution engine | execute.do-subst/append-replacement/translate-mb + compile.mark-subst-opts/setup-replacement/new-replacement (exec side), macro-ymap-length | ~6 |
| T8 | debug traces | debug.* (13) + execute.debug-print-end-of-cycle/input/line + design debug.debug-print-command | 17 |
| T9 | CLI core | sed.main/usage/cleanup/contact + error surface | ~5 |
| T10 | file modes | execute.process-files/open-next-file/last-file-with-data-p/get-backup-file-name/print-file/read-always-fail, utils.register-cleanup-file/remove-cleanup-file/cancel-cleanup/ck-fopen/ck-fdopen/ck-fread/ck-fwwrite/ck-getdelim/ck-rename/do-ck-fclose/utils-fp-name/follow-symlink, design utils.ck-fclose/ck-fflush/ck-mkstemp, sed.selinux-support | ~24 |

The 82 `include-*` and 7 non-functional `macro-*` specs are context only (macro-bracket-constants and macro-ymap-length ARE functional, mapped above). Functional list re-derivable: `ls spike/runs/phase1/sed/specs/impl/ | grep -v -E 'include-|macro-'`.

Known gap (recorded, not fixed): `l` command has NO store spec → not implemented; `cmd-l.sh` and `-l/--line-length` handling become documented exclusion candidates at T11 triage (owner confirms at 4e).

## Prerequisites (before T1)

1. On `main`, tree clean (smoke-count fix already committed: `f89efa9`).
2. Reference binary exists: run `implementations/sed/tools/build-reference.sh` → `implementations/sed/.reference/build/sed/sed` (GNU sed 4.10, idempotent via fingerprint.json).
3. `pnpm install` healthy; `pnpm -r build && pnpm -r test` green (core 146 + mcp 16).
4. Create execution branch: `git checkout -b phase4-sed-impl` from main (repo precedent: in-place branch, as with phase4-oracle).
5. Run ledger initialized in T1 Step 1 (dir `spike/runs/phase4/4d-sed/`).

## Conventions

**Gates** — G1/G2/G3 as defined in Global Constraints. Full-suite runs always use `--timeout 120` (Node startup overhead; the 30s default is for the C reference).

**Corpora** — `implementations/sed/tests/corpus/` is gitignored (regenerate, don't commit):
- `regex-4d.jsonl`: `npx tsx scripts/characterize.ts generate --store spike/runs/phase1/sed/specs --corpus implementations/sed/tests/corpus/regex-4d.jsonl --binary implementations/sed/.reference/build/sed/sed --max 200 --seed 42` (T4).
- `4d-full.jsonl`: same command with `record --source-tree spike/targets/sed` over all scripts (T12).

**Ledger** — T1 initializes:
`npx tsx spike/scripts/checkpoint.ts init spike/runs/phase4/4d-sed --run-id phase4-4d-sed --target implementations/sed --source-root spike/targets/sed --store-root spike/runs/phase1/sed/specs --plan docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md`
Each task records: `npx tsx spike/scripts/checkpoint.ts record spike/runs/phase4/4d-sed --index <task#> --mined <specs consumed> --verified <true iff gates green> --decided <confirmed iff green> --note "<gate commands + results + deferred families>"`.

**Triage rules (wg-implement):** regex/command failures caused by not-yet-implemented features → DEFER with ledger note naming the owning task (that task's gate pays it back). Failures caused by implemented features → fix, or under_review + blocked if spec-problem. Spec contradiction/gap → under_review via store API + event + blocked. Never work around.

**Oracle probe pattern:** when a test's exact expected value is not pinned by a spec, probe the reference binary and pin the assertion from probe output + spec body. E.g. `printf 'a' | implementations/sed/.reference/build/sed/sed 's/a/b/' | od -An -c`.

---

## Task 1: Scaffold `@wagui/sed` in the pnpm workspace + run ledger

**Files:**
- Modify: `pnpm-workspace.yaml` (packages += `"implementations/*"`)
- Create: `implementations/sed/package.json`, `implementations/sed/tsconfig.json`, `implementations/sed/tsconfig.build.json`, `implementations/sed/bin/sed` (chmod +x), `implementations/sed/src/index.ts`, `implementations/sed/src/version.ts`, `implementations/sed/src/cli.ts`, `implementations/sed/src/__tests__/cli.test.ts`
- Create: `spike/runs/phase4/4d-sed/` (via checkpoint init)

**Interfaces:**
- Consumes: pnpm workspace pattern from `@wagui/mcp` (private, type module, scripts build/test/typecheck mirroring it).
- Produces:
  - `package.json`: `{"name":"@wagui/sed","version":"0.1.0","private":true,"type":"module","bin":{"sed":"bin/sed"},"scripts":{"build":"tsc -p tsconfig.build.json","test":"vitest run","typecheck":"tsc --noEmit"},"dependencies":{"@wagui/core":"workspace:*"},"devDependencies":{"@types/node":"^22.0.0","tsx":"^4.23.15","typescript":"^5.5.0","vitest":"^2.0.0"}}`
  - `version.ts`: `export const VERSION = "0.1.0"; export function versionLine(): string; // → "(wagui-sed) 0.1.0"`
  - `cli.ts`: `export function run(argv: string[]): number` — sync. T1 stub: `--version`/`-V` → stdout `versionLine() + "\nwagui sed — spec-driven reimplementation; not GNU sed.\n"`, return 0; otherwise stderr stub line, return 2.
  - `bin/sed` (executable): `#!/usr/bin/env node` / `import { run } from "../dist/cli.js";` / `process.exitCode = run(process.argv.slice(2));`

**Steps:**
- [ ] **Step 1: Init run ledger** — run the checkpoint init command from Conventions; then `checkpoint.ts status spike/runs/phase4/4d-sed` shows run-id/plan/targets.
- [ ] **Step 2: Modify `pnpm-workspace.yaml`** — packages: `["packages/*", "implementations/*"]`; keep allowBuilds as-is. Run `pnpm install` — expect `implementations/sed` listed as workspace project, lockfile updated.
- [ ] **Step 3: Write package.json, tsconfig.json, tsconfig.build.json** — mirror `@wagui/mcp` (build script per above; tsconfig.build.json: `outDir: dist`, `rootDir: src`, exclude `src/__tests__`, declaration false, strict on; tsconfig.json: noEmit dev config). Do NOT create implementations/sed/tests yet beyond dirs the steps need.
- [ ] **Step 4: Write failing test** `src/__tests__/cli.test.ts`:
  - `"prints the version line"`: `spawnSync(process.execPath, [<repoRoot>/implementations/sed/bin/sed, "--version"])` → status 0, stdout starts with `"(wagui-sed) 0.1.0"`, contains `"not GNU sed"`.
  - `"stub exits 2 on bare invocation"`: spawn with no args → status 2.
- [ ] **Step 5: Run test, verify it fails** — `cd implementations/sed && pnpm test` → FAIL (bin/sed does not exist).
- [ ] **Step 6: Implement** version.ts, cli.ts stub, bin/sed (chmod +x), index.ts re-exporting both. `pnpm test` → PASS (2 tests).
- [ ] **Step 7: G1** — repo root `pnpm -r build && pnpm -r test` → green (core 146 + mcp 16 + sed 2).
- [ ] **Step 8: Ledger record** — `--index 1 --mined 0 --verified true --decided confirmed --note "T1 scaffold; G1 green; no specs consumed"`.
- [ ] **Step 9: Commit** — `git add pnpm-workspace.yaml pnpm-lock.yaml implementations/sed spike/runs/phase4/4d-sed docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md` (include this plan file) → `feat(sed): 4d T1 — @wagui/sed scaffold in pnpm workspace + bin/sed launcher + run ledger`.

---

## Task 2: Byte buffer, line operations, mbcs, panic

**Files:**
- Create: `implementations/sed/src/buffer.ts`, `implementations/sed/src/mbcs.ts`, `implementations/sed/src/__tests__/buffer.test.ts`, `implementations/sed/src/__tests__/mbcs.test.ts`

**Interfaces:**
- Consumes specs: `utils.init-buffer`, `utils.get-buffer`, `utils.add-buffer`, `utils.size-buffer`, `utils.free-buffer`, design `utils.add1-buffer`, `execute.resize-line`, `execute.line-init`, `execute.line-reset`, `execute.line-copy`, `execute.line-exchange`, `execute.line-append`, `execute.str-append`, `execute.str-append-modified`, `mbcs.initialize-mbcs`, `mbcs.is-mb-char`, `utils.panic`. C source: `spike/targets/sed/sed/utils.c`, `sed/execute.c`, `sed/mbcs.c`.
- Produces (`buffer.ts`) — **synced to the C-faithful implementation (see Design Conformance Note 5):**
  - Constants: `EXIT_PANIC = 4`, `INITIAL_BUFFER_SIZE = 50`, `DFA_SLOP = 1`; `REPL_ASIS/REPL_UPPERCASE/REPL_LOWERCASE/REPL_UPPERCASE_FIRST/REPL_LOWERCASE_FIRST/REPL_MODIFIERS` (sed.h enum replacement_types).
  - `export class ByteBuf { bytes: Uint8Array; size: number; constructor(initial?: number); }` ≙ struct buffer.
  - `export function initBuffer(): ByteBuf;`
  - `export function addBuffer(b: ByteBuf, p: Uint8Array): number; // append p; returns copy-start offset (C returns memcpy result); grows to max(needed, 2*cap)`
  - `export function getBuffer(b: ByteBuf, start: number, end: number): Uint8Array; // copy of [start,end)`
  - `export function sizeBuffer(b: ByteBuf): number;`
  - `export function add1Buffer(b: ByteBuf, c: number): number | null; // design utils.add1-buffer; c === -1 (EOF) appends nothing → null`
  - `export function freeBuffer(b: ByteBuf | null): void; // NULL-safe`
  - `export interface Line { text: Uint8Array; active: number; length: number; chomped: boolean; }` ≙ struct line; live bytes = `text[active..active+length)`; byte-mode omits C mbstate.
  - `export function createLine(state?: Line, initialSize?: number): Line; // line_init — chomped = true`
  - `export function resizeLine(l: Line, len: number): void; // execute.resize_line — folds inactive prefix when alloc < inactive>>1, else grows in place`
  - `export function lineReset(l: Line, state?: Line): void; // chomped untouched`
  - `export function lineCopy(from: Line, to: Line, state?: Line): void; // g/h — overwrite to's content AND chomped flag; arg order (from,to) per C`
  - `export function lineAppend(dst: Line, src: Line, delim: number, state?: Line): void; // G/H — one delim byte then src live bytes; chomped follows source`
  - `export function lineExchange(a: Line, b: Line, state?: Line): void; // x — swaps whole structs in place`
  - `export function strAppend(to: Line, string: Uint8Array): void; // byte mode skips C MBRLEN resync loop`
  - `export function strAppendModified(to: Line, string: Uint8Array, type: number): void; // ONE type param (C signature): REPL_ASIS degrades to strAppend; sticky L/U apply to every char; one-shot FIRST bits convert first char only then clear; NUL/invalid byte → raw copy (sticky bits survive); WCRTOMB-failure throw deferred to the multibyte task`
  - `export function panicMessage(program: string, msg: string): string; // pure: "program: msg\n"`
  - `export function panic(programName: string, msg: string): never; // stderr + process.exit(EXIT_PANIC)`
- Produces (`mbcs.ts`):
  - `export interface MbcsGlobals { isUtf8: boolean; mbCurMax: number; }`
  - `export function initializeMbcs(env: Record<string, string | undefined> = process.env): void; // env injectable for deterministic tests; codeset = LC_ALL||LC_CTYPE||LANG matching /UTF-?8/i`
  - `export function mbcsState(): Readonly<MbcsGlobals>;`
  - `export function isMbChar(buf: Uint8Array, i: number): boolean; // byte mode: false for all i; UTF-8 mode: true for bytes of valid sequences incl. incomplete-but-valid prefix at buffer end; false for invalid bytes; NUL → true (C TODO case; documented doc/code mismatch)`
  - Locale mode detection: env `LC_ALL`/`LC_CTYPE`/`LANG` matching `/UTF-?8/i` → multibyte mode; else byte mode.

**Steps:**
- [x] **Step 1: Read cited specs + source** — the ~19 spec bodies in `spike/runs/phase1/sed/specs/impl/` (and design add1-buffer) + `sed/utils.c`/`execute.c`/`mbcs.c` line ranges they cite. Note exact growth strategy, resize_line behavior, chomped-flag flow.
- [x] **Step 2: Write failing tests** `buffer.test.ts` (init/add/get/size/free; line-copy independence — mutating src after copy does not change dst; line-exchange swaps contents in place, not references; line-append = delimiter+src bytes; str-append of NUL byte and invalid UTF-8 bytes round-trips exactly; resizeLine grows and preserves bytes) and `mbcs.test.ts` (byte mode: isMbChar false for ASCII, true for multi-byte sequence bytes only in multibyte mode; initializeMbcs idempotent).
- [x] **Step 3: Run tests, verify fail** — `pnpm test` in implementations/sed → FAIL (modules missing).
- [x] **Step 4: Implement buffer.ts + mbcs.ts** per pinned signatures and spec bodies. `pnpm test` → PASS.
- [x] **Step 5: G1** — root `pnpm -r build && pnpm -r test` green. (G2/G3 not applicable yet.)
- [x] **Step 6: Ledger record** — `--index 2 --mined 19 --verified true --decided confirmed --note "T2 buffer/line/mbcs; unit tests 41 pass (sed pkg); G1 green"`.
- [x] **Step 7: Commit** — `feat(sed): 4d T2 — byte buffer, line ops, mbcs, panic (utils/execute/mbcs specs)`.

---

## Task 3: Regex parser (BRE/ERE → AST) + normalize-text

**Files:**
- Create: `implementations/sed/src/regex/ast.ts`, `implementations/sed/src/regex/parse.ts`, `implementations/sed/src/regex/normalize.ts`, `implementations/sed/src/__tests__/parse.test.ts`, `implementations/sed/src/__tests__/normalize.test.ts`

**Interfaces:**
- Consumes specs: `regexp.compile-regex`, `regexp.compile-regex-1`, `regexp.dfaerror`, `compile.match-slash`, `compile.inchar`, `compile.savchar`, `compile.normalize-text`, `compile.bad-prog`, `compile.bad-prog-notranslate`, `compile.snarf-char-class`, `macro-bracket-constants`, design `regexp.dfawarn`. C source: `sed/compile.c` (compile_regex, normalize_text, inchar, savchar), `sed/regexp.c`.
- Produces (`ast.ts`) — **synced to the as-built shapes (see Design Conformance Note 6):**
  - `export type RegexNode = { kind: "char"; byte: number } | { kind: "anyChar" } | { kind: "anchorStart" } | { kind: "anchorEnd" } | { kind: "wordBoundary"; which: "b" | "B" | "start" | "end" } | { kind: "wordChar"; negated: boolean } | { kind: "class"; negated: boolean; items: ClassItem[] } | { kind: "group"; sub: RegexNode[] } | { kind: "backref"; n: number } | { kind: "alt"; branches: RegexNode[][] } | { kind: "repeat"; min: number; max: number | null; body: RegexNode };`
  - `export type ClassItem = { kind: "char"; byte: number } | { kind: "range"; from: number; to: number } | { kind: "posixName"; name: string } | { kind: "collSymOrBrkt"; text: string };` (posixName set: alpha alnum ascii blank cntrl digit graph lower print punct space upper word xdigit.)
  - `export class RegexError extends Error { readonly charPos: number; constructor(message: string, charPos: number); }` — charPos is pattern/byte-relative; CLI layer (T5/T9) maps it to the script-cursor position GNU reports.
- Produces (`parse.ts`):
  - `export interface ParseOptions { extended: boolean; posixBasic?: boolean; }` — posixBasic = --posix (POSIXLY_BASIC: GNU extensions off; default false).
  - `export function parseRegex(pattern: Uint8Array, opts: ParseOptions): RegexNode[]; // throws RegexError; pattern bytes are post-normalize-text`
- Produces (`normalize.ts`) — **extracted from parse.ts (deviation, Note 6):**
  - `export type NormalizeMode = "buffer" | "replacement" | "regex";`
  - `export function convertNumber(s: Uint8Array, base: number): { byte: number; end: number }; // compile.convert-number — s[0] is the radix letter; value truncates to 0xFF; no digits → the radix letter byte itself; end = first unconsumed index. Reused by T5.`
  - `export function normalizeText(src: Uint8Array, opts: { mode: NormalizeMode; posixlyExtended?: boolean }): Uint8Array; // compile.normalize-text (compile.c:1306-1428); known escapes a f n r t v; \d \x \o via convertNumber base 10/16/8; replacement mode adds extra backslash before & and \ produced by \d\x\o; \c via toupper XOR 0x40 (recursive \\c throws); unknown escape passes backslash up except buffer mode; bracket_state machine active iff mode==="regex" && posixlyExtended===false. Byte-oriented port: C MBRLEN multibyte branch is dead code under LC_ALL=C (documented deviation).`
- Behavior pins (probe-verified vs GNU sed 4.10 + glibc regex(3); full rule list in parse.ts header): unmatched `[` → RegexError; BRE leading `*`/`\{` degrade to literals, ERE leading `*` `+` `?` `{` error; BRE `^*` = anchor + literal `*`, ERE operator-after-anchor errors; nested repeat `a**` valid in GNU, error iff (!extended && posixBasic); `\0` literal '0', `\1`-`\9` backrefs (n ≤ groupsOpened) else error; unknown escape `\c` → literal 'c'; **ERE RE_CONTEXT_INDEP_ANCHORS: ^ $ always anchors; BRE ^ anchors at sequence start only, $ at end / before ) | \) \| (dfa.c left>1 lookahead)**; class dash literal iff first content position or next is ]/end, else range from preceding single-char item (end<start → "Invalid range end"); collating/equivalence/POSIX symbols need nested `[`, unterminated → "Unmatched [ or [^" at class start; backslash inside class is literal `\` and does not escape `]`; --posix degrades `\b \B \< \> \w \W` to literals.

**Steps:**
- [x] **Step 1: Read cited specs + `sed/compile.c`** (normalize_text ~L437 region, compile_regex, inchar, savchar, snarf_char_class) + `macro-bracket-constants` for the POSIX class name set. — done; 14 specs read, C source verified (normalize_text compile.c:1306-1428, convert_number compile.c:243-283).
- [x] **Step 2: Write failing tests** `parse.test.ts` + `normalize.test.ts` — done; expectations re-derived from C source + reference-binary probes after first run exposed 4 wrong pins (ERE anchors, [--0] range, [a\]] trailing ], convertNumber x1zz).
- [x] **Step 3: Run tests, verify fail.** — done (RED: 4 parser/test-pin failures on first run).
- [x] **Step 4: Implement ast.ts + parse.ts (+ normalize.ts).** `pnpm test` → PASS (sed pkg 113/113).
- [x] **Step 5: G1** green (root `pnpm test`: core 146+ sed 113 + mcp 16; typecheck OK; build OK).
- [x] **Step 6: Ledger record** — done: `--index 3 --mined 14 --verified true --decided confirmed`, note "T3 regex parser BRE/ERE + normalize-text; unit 113/113 green, root suite green, typecheck OK; probe-verified GNU 4.10 anchor/class/escape rules; corpus+differential deferred to T4 (R1 gate)".
- [x] **Step 7: Commit** — `feat(sed): 4d T3 — POSIX regex parser BRE/ERE + normalize-text (regexp/compile specs)`.

---

## Task 4: Regex matcher — leftmost-longest + R1 HARD GATE

**Files:**
- Create: `implementations/sed/src/regex/match.ts`, `implementations/sed/src/__tests__/match.test.ts`, `implementations/sed/src/__tests__/match-differential.test.ts`
- Create (generated): `implementations/sed/tests/corpus/regex-4d.jsonl`

**Interfaces:**
- Consumes specs: `regexp.match-regex`, `regexp.release-regex` (+ T3's parse output). C source: `sed/regexp.c` match_regex, `sed/execute.c` do_subst call sites.
- Produces:
  - `export type Match = { start: number; end: number; captures: ({ start: number; end: number } | null)[] };`
  - `export function matchAt(nodes: RegexNode[], input: Uint8Array, at: number): Match | null; // leftmost-longest semantics from position `at`; POSIX, NOT JS RegExp leftmost-first`
  - `export function searchRegex(nodes: RegexNode[], input: Uint8Array, from: number): Match | null;`
  - `export function substitute(nodes: RegexNode[], repl: Uint8Array, input: Uint8Array, opts: { global: boolean }): { out: Uint8Array; changed: boolean }; // minimal substitution: literal bytes, \& (whole match), \1..\9 (captures), \\ ; T7 extends with case ops via strAppendModified semantics. Empty-match skip rule per execute.do-subst comment (baaaac / s,a*,x,g → xbxcx).`
- Semantics pins (from regexp.match-regex + GNU regex library): leftmost-longest (POSIX); `.` does not match `\n` unless REG_NEWLINE context demands — per match-regex body: pattern space may contain `\n` (N/H); `^`/`$` anchor to buffer start/end and (GNU sed default) not mid-buffer newlines — verify with oracle probes: `seq 2 | <ref> 'N;s/^/X/g'` (never matches) vs our tests. Backreferences `\1`-`\9` inside regex. `releaseRegex(nodes)` frees DFA state (no-op in TS but keep API per spec).
- Differential test (`match-differential.test.ts`): imports `{ extractVocabulary, STDIN_SAMPLE_POOL }` from `"@wagui/core"` (re-exported at `packages/core/src/index.ts:20`). Cases: vocabulary regexes (from store specs) × pool lines (seeded subset, max ~200). For each: expected = reference `sed "s<delim>PAT<delim>[<&>]..."`-style — concretely: `printf '%s' line | <ref> "s$delim$pattern$delim[$esc\&$esc]g"` where the replacement wraps each match in `[` `]` with `&` escaped; actual = `substitute(nodes, encode("[&]"), line, { global: true })`. Skip entire suite if reference binary missing.

**Steps:**
- [x] **Step 1: Read `regexp.match-regex` + `regexp.release-regex` bodies + `sed/regexp.c` match_regex**; run oracle probes for the anchor/newline/backref/leftmost-longest pins above; record probe outputs in test comments. — done; specs + regexp.c read; anchor/newline/backref/leftmost-longest pins probe-verified against GNU sed 4.10, outputs recorded in match.test.ts comments.
- [x] **Step 2: Write failing unit tests** `match.test.ts` — hand-pinned: leftmost-longest (`matchAt([a|ab], "ab", 0)` → {start:0,end:2} not end:1 — the JS-vs-POSIX discriminator); anchors; classes; backrefs; empty-match rule (`searchRegex` + substitute on `baaaac` with `a*`→`x`, global → `xbxcx`); `.` vs `\n`; capture group numbering. — done; 30 tests covering all listed pins.
- [x] **Step 3: Run tests, verify fail** — `pnpm test` FAIL. — done (RED: match.ts not yet implemented).
- [x] **Step 4: Implement match.ts** (backtracking or memoized engine with POSIX longest-match semantics; captures tracked in regarray-equivalent order). `pnpm test` → PASS. — done; match.ts (CPS enumeration, POSIX longest-match, regarray-order captures); sed pkg 30/30, full suite 145/145 green.
- [x] **Step 5: Generate corpus** — `npx tsx scripts/characterize.ts generate --store spike/runs/phase1/sed/specs --corpus implementations/sed/tests/corpus/regex-4d.jsonl --binary implementations/sed/.reference/build/sed/sed --max 200 --seed 42` → file written, N records (log N). — done; 200 records written (tests/corpus/ is gitignored by design).
- [x] **Step 6: Write + run differential test** — `pnpm test` (includes match-differential) → PASS or list divergences; divergences are bugs in matcher or parser → fix; if a divergence traces to a spec problem → under_review + blocked per failure procedure. — done; match-differential.test.ts 2/2 PASS: 30/30 live grid + 200/200 corpus replay byte-for-byte. Divergences found were test-harness bugs (missing closing delimiter in generated script, pickDelim order vs generate.ts, zero-line/empty-stream modeling), fixed; no matcher/parser divergences remained.
- [x] **Step 7: G2 (R1 family)** — `implementations/sed/tools/run-testsuite.sh --binary implementations/sed/bin/sed --exclusions implementations/sed/tools/exclusions.json --timeout 120 --filter 'compile-tests.sh,compile-errors.sh,regex-errors.sh,regex-max-int.sh,normalize-text.sh,bre-star-star.sh,word-delim.sh'` — NOTE: bin/sed still the T1 stub (exit 2) at this point, so this run is EXPECTED-RED for these families; its purpose is to enumerate the defer list (which failures are attributable to "script/CLI not yet implemented" vs. regex bugs — regex bugs must be fixed now). The R1 gate proper re-runs at T9 Step 4 when the CLI can drive scripts. **R1 disposition rule:** at T4 the hard gate = Steps 4+6 (unit + differential 100% green) plus the defer list recorded in the ledger note. Families needing flags/commands beyond bare `s///` defer to T6/T7/T9/T10 with owning task named. — done (via `bash` — script not executable); 7 total: 5 fail, all stub-attributable (outputTail "this stub only knows --version/-V"); 2 skipped by the scripts themselves (regex-max-int.sh, word-delim.sh, exit 77 — no action). Defer list → ledger: compile-tests.sh, compile-errors.sh, regex-errors.sh, bre-star-star.sh, normalize-text.sh → T5/T6/T7/T9 (script compiler + commands + CLI execution). No regex bugs.
- [x] **Step 8: G1** green. — done; root `pnpm -r build && pnpm -r test` green (sed 145, mcp 16, core; typecheck OK).
- [x] **Step 9: Ledger record** — `--index 4 --mined 2 --verified true --decided confirmed --note "T4 matcher; differential N/N; defer list: <families + owning tasks>"`. — done; batch 4 recorded (index 4, mined 2, verified, confirmed; note: differential 230/230 + defer list); totals mined 35 / confirmed 35.
- [x] **Step 10: Commit** — `feat(sed): 4d T4 — leftmost-longest regex matcher + differential gate (R1)`.

---

## Task 5: Script compiler (script source → Program) ✅ SHIPPED

**Files:**
- Create: `implementations/sed/src/script/ast.ts`, `implementations/sed/src/script/compile.ts`, `implementations/sed/src/__tests__/compile-script.test.ts`

**Interfaces (actual — C-faithful port of GNU sed 4.10 compile.c):**
- Consumes specs: T5 group from mapping table (~23 compile.* functional specs). C source: `sed/compile.c` (compile_program, compile_address, match_slash, snarf_char_class, setup_replacement, mark_subst_opts, read_text, setup_label, check_final_program, etc.).
- Produces (`script/ast.ts`):
  - `Addr` = `{kind:"null"} | {kind:"num";number} | {kind:"numMod";number;step} | {kind:"step";step} | {kind:"stepMod";step} | {kind:"last"} | {kind:"regex";regex:CompiledRegex|null}` — **separate a1/a2 (NO "range" node); a range is a2 !== null** (C: `struct addr` with `addr_type` enum).
  - `SedCmd` = `{a1:Addr|null; a2:Addr|null; bang:boolean; cmd:string; x:CmdData}` — `cmd` is the single command letter (C: `cur_cmd->cmd`); `x` is a flat `CmdData` union (C: `union { ... }` inside `struct sed_cmd`).
  - `CmdData` = `{kind:"none"} | {kind:"text";text:Uint8Array|null;textLength} | {kind:"intArg";value} | {kind:"jumpIndex";value} | {kind:"readcmd";fname;append} | {kind:"inf";info:FileInfo} | {kind:"outf";info:FileInfo} | {kind:"subst";data:Subst} | {kind:"translate";table:Uint8Array} | {kind:"label"}`.
  - `Subst` = `{regx:CompiledRegex|null; replacement:Replacement|null; numb; outf; global; print:number; eval; maxId}` — `print` is 0/1/2 (C bitfield), `replacement` is a linked list (C: `struct replacement` with `next`).
  - `Replacement` = `{prefix:Uint8Array; substId:number; type:number; next:Replacement|null}` — `type` is a REPL_* bitmask (not a "kind" enum); `substId` -1 = literal prefix, 0-9 = `\&`/`\1`..`\9`.
  - `CompiledRegex` = `{nodes:RegexNode[]; pattern:Uint8Array; icase; newline; begline; endline}`.
  - `SedProgram` = `{cmds:SedCmd[]; fileRead:FileInfo[]; fileWrite:FileInfo[]; noDefaultOutput:boolean}`.
  - `CompileError extends Error {charPos:number; ctx:{fileName;line;exprCount}}` — message is bare; CLI layer (T9) assembles `sed: -e expression #N, char M: <msg>`.
- Produces (`compile.ts`):
  - `export class ScriptCompiler { constructor(opts:CompileOptions); addScript(text:string):void; addFile(text:string,name:string):void; finish():SedProgram; }` — **class-based** (not functional), mirroring the C's global `prog_info`/`cur_input` state. `CompileOptions = {programName?; sandbox?; extended?; posix?}`.
  - Separate `-e`/`-f` accumulation lives at T9 (caller calls `addScript`/`addFile` in sequence, then `finish()`).
  - `charPos` = `prog.cur - prog.base` (-e mode); reset to 0 after `compileProgram` (mirrors C `prog.base=NULL; prog.cur=NULL`).
- Semantics pins (verified vs real GNU sed 4.10 binary): `unmatched {`→rc1 char0; `unexpected }`→rc1; `s/a`→rc1 "unterminated 's' command"; `s/\(a\)/\2/`→rc1 "invalid reference \2"; `1px`→rc1 "extra characters after command"; `a`→rc1 "expected \ after 'a', 'c' or 'i'"; `+2p`/`~2p`→rc1 "invalid usage of +N or ~N"; `0p`/`0,1p`→rc1 "invalid usage of line address 0"; `z`→rc0 (valid command); `t a` (no `:a`)→rc4 panic; bare `b`/`t`→rc0 (jump to end); `:a\nta`→rc0.
- POSIX_BASIC_FORBIDDEN set: `eFvzQTRW` (compile.c:970-974) + `a/i/l/=/r` with a2 → "command only uses one address".

**Steps (all complete):**
- [x] **Step 1: Read the ~23 compile.* spec bodies + `sed/compile.c`.**
- [x] **Step 2: Write failing tests** — 34 differential pins vs real GNU sed 4.10 binary + structural assertions (AST shape, address kinds, substitution split, label resolution, block bang, multi-script accumulation, text commands, sandbox, posix).
- [x] **Step 3: Run, verify fail.**
- [x] **Step 4: Implement.** 158/158 tests PASS (13 compile-script + 145 pre-existing).
- [x] **Step 5: G1** green. tsc clean.
- [x] **Step 6: Ledger record** — `--index 5 --mined 23 --verified true --decided confirmed --note "T5 compiler; 13 unit tests (34 differential pins + structural); defer list unchanged"`.
- [x] **Step 7: Commit** — `feat(sed): 4d T5 — script compiler: addresses, labels, commands, errors (compile.* specs)`.

---

## Task 6: Executor core — cycle loop + control commands

**Files:**
- Create: `implementations/sed/src/execute.ts`, `implementations/sed/src/__tests__/execute.test.ts`, `implementations/sed/src/__tests__/execute-e2e.test.ts`
- Modify: `implementations/sed/src/cli.ts` (minimal: `-n`/`-e` bare-script path so end-to-end tests can drive the binary — full flag surface lands at T9)

**Interfaces:**
- Consumes specs: T6 group from mapping table (~20 execute.* core) + command specs p P d D q n N b t T = x h H g G a i c. C source: `sed/execute.c`.
- Produces:
  - `export type Io = { out(b: Uint8Array): void; err(b: Uint8Array): void; };`
  - `export type ExecResult = { exit: number };`
  - `export function runProgram(program: Program, input: Uint8Array, io: Io, opts: { extended: boolean; quiet?: boolean; outFlags?: number }): ExecResult; // sync; drives pattern-space cycle loop: read → match addresses → execute matched commands → output; holds pattern-space ByteBuf pair + hold-space; appends queued for a/i/c per dump-append-queue/next-append-slot/release-append-queue; EOF handling per test-eof/read-file-line; closedown flushes missing-newline + hold-space-not-required rules per specs; q exits with given status`
  - Pattern space is a `ByteBuf` WITHOUT trailing delimiter unless input had one (chomped flag flows per read-pattern-space/line-append/output-line/output-missing-newline/closedown).
- cli.ts minimal wiring (this task): parse `-n` (suppress auto-print), `-e <script>` (repeatable), `--`, bare script operand; read stdin (or files at T10); build Program via compileScript; runProgram with Io writing stdout/stderr; exit code per ExecResult.

**Steps:**
- [ ] **Step 1: Read T6 spec bodies + `sed/execute.c`**; probe reference for: missing-newline behavior (`printf 'a' | <ref> 's/a/b/' | od -An -c`), `P`/`D` split semantics, `N`/`H`/`g`/`G` interaction with chomped lines, `q` exit codes (`printf 'a\nb\n' | <ref> '1q' ; echo $?` → 0? probe), `=` printing format (probe `printf 'a\nb\n' | <ref> 'n='`), `x` swap, `h H g G` semantics. Record probe outputs in test comments.
- [ ] **Step 2: Write failing unit tests** (drive runProgram with byte-array inputs, capture Io) — pinned cases per probes + Review Focus #2/#5: `printf 'a'` input → output `b` (no trailing newline added); `s/^/X/` on `N`-joined buffer does not match mid-buffer newline; empty-pattern `//` reuse across cycles; `D` delete-until-newline loop; `P` print-first-half.
- [ ] **Step 3: Write failing e2e tests** (spawn `bin/sed`): `-e '1,3p' -n` on 5-line input → lines 1-3 only; `q1` exit status; `=` numbering; multi-script `-e 's/a/x/' -e 's/b/y/'` applied in order.
- [ ] **Step 4: Run, verify fail; implement execute.ts + cli wiring. Tests PASS.**
- [ ] **Step 5: G1 + G2** — G2 filter `'stdin.sh,command-endings.sh,comment-n.sh,madding.sh,range-overlap.sh,uniq.sh,execute-tests.sh'` — NOTE: full flag surface (-i, file args, etc.) arrives at T9/T10, so some family scripts still red; disposition per Triage: defer flag-caused failures to T9/T10 (name them), fix core-loop failures now, block on spec problems. Expected: core command families substantially green.
- [ ] **Step 6: Ledger record** — `--index 6 --mined 20 --verified <true|false> ... --note "T6 executor; defer list: <...>"`.
- [ ] **Step 7: Commit** — `feat(sed): 4d T6 — executor cycle loop + control commands (execute.* specs)`.

---

## Task 7: Substitution engine — s/// flags + y/// + case ops

**Files:**
- Create: `implementations/sed/src/subst.ts`, `implementations/sed/src/__tests__/subst.test.ts`, `implementations/sed/src/__tests__/subst-e2e.test.ts`
- Modify: `implementations/sed/src/execute.ts` (wire s/y commands + post-subst actions p/N/e), `implementations/sed/src/regex/match.ts` (substitute extension via strAppendModified path)

**Interfaces:**
- Consumes specs: `execute.do-subst`, `execute.append-replacement`, `execute.translate-mb`, `compile.mark-subst-opts`, `compile.setup-replacement`, `compile.new-replacement`, `macro-ymap-length`. C source: `sed/execute.c` do_subst/append_replacement/translate_mb.
- Produces (`subst.ts`):
  - `export const SUBST_G = 1, SUBST_P = 2, SUBST_N = 4, SUBST_E = 8, SUBST_W = 16;` — **bit positions per compile.mark-subst-opts spec body; pin exact values from spec before coding.**
  - `export function runSubst(cmd: Command, ps: ByteBuf, io: Io, opts): void; // replacement expansion: literal bytes via strAppend, \& whole match, \1..\9 captures, \\ , case ops \l \u \L \U per strAppendModified rules, \n \t etc. via normalize-text-at-compile or expansion (per setup-replacement spec); flags: g (global), N (count limit), p (print), e (shell out: pattern space becomes command line, output streams back, trailing delimiter stripped — child_process spawnSync with shell; per do-subst bit1), w (append to file); empty-replacement truncation cases per do-subst body`
  - `export function runTranslate(cmd: Command, ps: ByteBuf): void; // y/src/dst/ — length mismatch → error per spec + macro-ymap-length (y: found N chars, M chars message surface at T9); per-byte translation in byte mode; multibyte translation per translate-mb when locale mode demands`
- do-subst body details to honor: static-regex reuse (our AST caching equivalent), empty-match skip rule, count-limit early-exit paths (offset-0 match consume; end-of-line truncate), s_accum chomped inheritance, buffer exchange without copying mbstate.

**Steps:**
- [ ] **Step 1: Read spec bodies + `sed/execute.c` do_subst region**; probe reference for every flag: `s` + `g`, `2` (count limit), `p` with/without `-n`, `e` (`printf 'a\n' | <ref> 's/a/echo HI/e'` → `HI`), `w` (`printf 'a\n' | <ref> -e 's/a/b/w /tmp/x' - ...` probe with temp file), `N` numeric, `l` (out of scope — see known gap). Record probes.
- [ ] **Step 2: Write failing tests** — unit (subst.ts) + e2e (bin/sed): case ops `s/.*/\L&/`, `s/.*/\Uhello/`, sticky vs one-shot rules; `y/abc/dog/`; y length mismatch error text+exit; count limit `s/a/x/2` on `aaa`; `p` flag duplication with `-n`; empty replacement delete semantics; `w` file append; `e` command execution.
- [ ] **Step 3: Run, verify fail; implement. Tests PASS.**
- [ ] **Step 4: G3** — generate if needed (already at T4): `npx tsx scripts/characterize.ts replay --corpus implementations/sed/tests/corpus/regex-4d.jsonl --binary implementations/sed/bin/sed` → **exit 0, 100% match. This satisfies the design's "regex-family corpus passes fully" gate (interpretation recorded in design-conformance note below).** Any failure: regex/subst bug → fix; spec problem → under_review + blocked.
- [ ] **Step 5: G2** — filter `'subst-options.sh,subst-replacement.sh,subst-mb-incomplete.sh,title-case.sh,mac-mf.sh,mb-y-translate.sh,eval.sh,xemacs.sh'` — fix implemented-feature failures; defer spec-problem ones (under_review + blocked, stop).
- [ ] **Step 6: Design-conformance note** — append a short section to this plan file (or ledger note) recording the R1 gate interpretation: T4 = unit differential + reachable harness subset (hard, before script/CLI build); corpus replay = T7 G3 (all s/y flags implemented). Owner may reject and force an earlier full-corpus gate.
- [ ] **Step 7: G1** green.
- [ ] **Step 8: Ledger record** — `--index 7 --mined 7 --verified true --decided confirmed --note "T7 subst engine; G3 regex-4d 100%; G2 families green/excision list"`.
- [ ] **Step 9: Commit** — `feat(sed): 4d T7 — substitution engine: s/// flags, y///, case ops, e/w (do-subst specs) + regex corpus replay 100%`.

---

## Task 8: `--debug` trace printer

**Files:**
- Create: `implementations/sed/src/debug.ts`, `implementations/sed/src/__tests__/debug.test.ts`
- Modify: `execute.ts` (emit trace points), `cli.ts` (parse `--debug=...` per sed.main/debug specs)

**Interfaces:**
- Consumes specs: `debug.*` (13) + `execute.debug-print-end-of-cycle`, `execute.debug-print-input`, `execute.debug-print-line` + design `debug.debug-print-command`. C source: `sed/debug.c`, execute.c debug call sites.
- Produces:
  - `export type DebugSink = (channel: string, lines: string[]) => void;`
  - `export function makeDebugSink(spec: string): DebugSink; // --debug=<spec> parsing per debug specs; channels per debug.* (e.g. address, cmd, input, output, regex...) — pin exact channel list + formats from spec bodies + reference probes`
  - `runProgram` gains optional `debug?: DebugSink` — trace points at cycle boundaries per execute.debug-print-end-of-cycle etc.
- Format pinning: GNU sed's `--debug` output format is intricate; pin assertions from reference probes (`<ref> --debug=... input`) captured into test fixtures — do NOT guess. If a debug channel's exact format cannot be matched, that script's disposition at T11 is documented exclusion (with spec-problem check first).

**Steps:**
- [ ] **Step 1: Read debug.* spec bodies + `sed/debug.c`; run reference probes for each channel (`--debug` full, and per-channel); record outputs.**
- [ ] **Step 2: Write failing tests** — snapshot-style: captured reference output lines for representative inputs vs our sink output.
- [ ] **Step 3: Run, verify fail; implement; tests PASS.**
- [ ] **Step 4: G2** — filter `'debug-label.sh,panic-tests.sh'`; **G1** green.
- [ ] **Step 5: Ledger record** — `--index 8 --mined 17 ...`.
- [ ] **Step 6: Commit** — `feat(sed): 4d T8 — --debug traces (debug.* specs)`.

---

## Task 9: CLI core — flags, multi-script, usage, error surface, exit codes

**Files:**
- Modify: `implementations/sed/src/cli.ts` (full flag surface), `implementations/sed/src/__tests__/cli-flags.test.ts`, `implementations/sed/src/__tests__/cli-errors.test.ts`

**Interfaces:**
- Consumes specs: `sed.main`, `sed.usage`, `sed.cleanup`, `sed.contact` + error-surface specs (compile.bad-prog, regex errors). C source: `sed/sed.c` (shortopts `"bsnrzuEe:f:l:i::V:"`, usage text), `sed/sed.main` spec body.
- Produces: `run(argv): number` full surface: `-n/--quiet/--silent`, `-e <script>` (repeatable, concatenated in order), `-f <file>` (script from file, repeatable), `--posix`, `-E/-r/--regexp-extended`, `-i[SUFFIX]` (T10 behavior; T9 accepts + parses), `--sandbox` (T10), `-z/--separate` (T10), `-s/--separate-args` (T10), `--follow-symlinks/-L` (T10), `-u/--unbuffered` (accept; no-op or line-flush per spec), `--version/-V`, `--help`, `--usage`?, bare script operand, `--`, file operands (T10), exit codes: 0 success, 2 usage error? **PIN from sed.main spec body + reference probes (`<ref> --bogus; echo $?` → probe says 4?)**; error surface: `sed: -e expression #N, char M: <msg>` assembled from CompileError/RegexError {message, charPos}; `sed: <file>: <msg>` for file errors. Usage text mirrors `sed.usage` spec with our version line (versionLine + "not GNU sed" disclaimer per T1 stub pattern).
- `-l/--line-length`: parse-and-accept only; the `l` command itself is unimplemented (no spec) — invoking `l` → error message + documented exclusion candidate.

**Steps:**
- [ ] **Step 1: Read sed.main/sed.usage/sed.cleanup/sed.contact bodies + `sed/sed.c`; probe reference: `--bogus` exit code, `-e`+`-f` mixing order, `--posix` behavior diff, `-E` vs BRE, missing-file error text, bad-script error text+exit.**
- [ ] **Step 2: Write failing tests** (spawn bin/sed): `--version`; `--help` exit 0 contains usage; `-e 's/a/b/' -e 's/b/c/'` order; `-f <tmpfile>`; unknown option → exit code per probe + `sed:` prefix message; script error → `sed: -e expression #1, char N: ...` shape; `-E` enables `(...)`; no-args-with-stdin behavior per stdin.sh spec.
- [ ] **Step 3: Run, verify fail; implement; tests PASS.**
- [ ] **Step 4: G2** — filter `'help.sh,distrib.sh,stdin-prog.sh,missing-filename.sh,convert-number.sh,recursive-escape-c.sh,unbuffered.sh'` — help.sh/distrib.sh compare usage text: pin from reference `--help`/`--version` output + usage spec; triage residual diffs. **Also re-run T4 deferred families** (`compile-tests.sh,compile-errors.sh,regex-errors.sh,regex-max-int.sh,normalize-text.sh,bre-star-star.sh,word-delim.sh`) — the R1 defer list must now pay back: all green or dispositioned (implemented-feature failures = fix now; spec-problem = under_review + blocked).
- [ ] **Step 5: G1** green.
- [ ] **Step 6: Ledger record** — `--index 9 --mined 5 ... --note "T9 CLI; R1 defer list paid back: <status>"`.
- [ ] **Step 7: Commit** — `feat(sed): 4d T9 — CLI core: flags, -e/-f, usage, error surface, exit codes (sed.main/usage specs)`.

---

## Task 10: File modes — multi-file, -i, sandbox, cleanup, r/w, posix-mode

**Files:**
- Create: `implementations/sed/src/files.ts`, `implementations/sed/src/__tests__/files.test.ts`, `implementations/sed/src/__tests__/files-e2e.test.ts`
- Modify: `execute.ts` (Io gains file hooks), `cli.ts` (wire), `subst.ts` (w flag wiring already stubbed → real)

**Interfaces:**
- Consumes specs: T10 group from mapping table (~24). C source: `sed/execute.c` process_files/get_backup_file_name/read_file, `sed/utils.c` cleanup registry + ck-* family, `sed/sed.c` -i/-z/-s/--sandbox handling.
- Produces:
  - `files.ts`: `export type FileIo = { readFile(p): Uint8Array | null; writeFile(p, b): void; appendFile(p, b): void; }; export function processFiles(program: Program, files: string[], opts): number; // multi-file loop per execute.process-files: stdin when no files; read-file-line per file; open-next-file; last-file-with-data-p; -i[SUFFIX]: in-place via temp file + rename per get-backup-file-name (SUFFIX semantics: attached suffix or `.bak`-style per spec — PIN from spec+probes); cleanup registry per utils.register-cleanup-file/remove-cleanup-file/cancel-cleanup (atexit analog: finally-style teardown, ck-fclose/ck-fflush/ck-rename error handling per design specs); follow-symlinks per utils.follow-symlink`
  - `execute.ts`: commands `r <file>` (append file to pattern space), `w <file>` (append pattern space to file), `W`? (not in scope unless spec'd), `-z` (NUL-delimited records: record separator `\0` instead of `\n` — per execute/read specs), `-s` (separate args: each file gets its own script? — PIN from spec), `--sandbox` (execution restrictions per sed sandbox spec — probe `sandbox.sh` requirements), `-o` stream flag (do-subst bit4 per do-subst body).
- `-i` suffix edge: `-i` with no suffix vs `-i.bak` vs `-i .bak` (GNU treats space-suffixed as error? PIN from in-place-hyphen.sh + spec).

**Steps:**
- [ ] **Step 1: Read T10 spec bodies + `sed/execute.c`/`sed/utils.c`; probe reference: `-i.bak`, `-i` bare, `r`/`w` files, `-z` with NUL data (`nulldata.sh` needs), `--sandbox` violations, multiple files + `$` address, `-s` semantics, symlink following.**
- [ ] **Step 2: Write failing e2e tests** (tmpdirs): `-i.bak` leaves backup + edits in place; `-i` no-suffix behavior per probe; `r`/`w` commands; multi-file processing with per-file pattern space; `q` mid-file closes remaining files (cleanup); `-z` NUL records; sandbox denial error shape per sandbox.sh/spec.
- [ ] **Step 3: Run, verify fail; implement; tests PASS.**
- [ ] **Step 4: G2** — filter `'in-place-hyphen.sh,in-place-suffix-backup.sh,inplace-hold.sh,inplace-selinux.sh,follow-symlinks.sh,follow-symlinks-stdin.sh,nulldata.sh,sandbox.sh,temp-file-cleanup.sh,posix-mode-ERE.sh,posix-mode-N.sh,posix-mode-addr.sh,posix-mode-bad-ref.sh,posix-mode-s.sh,posix-backslash-warn.sh'` — disposition per Triage; `--posix` behavior diffs (no `\s`, no GNU extensions) are implemented-feature failures → fix.
- [ ] **Step 5: G3** — replay `regex-4d.jsonl` still exit 0 (no regression). **G1** green.
- [ ] **Step 6: Ledger record** — `--index 10 --mined 24 ...`.
- [ ] **Step 7: Commit** — `feat(sed): 4d T10 — file modes: multi-file, -i backups, sandbox, r/w, -z, posix-mode (execute/utils specs)`.

---

## Task 11: Full testsuite run + triage + exclusions proposal

**Files:**
- Create: `implementations/sed/tests/harness-report.json` (committed), `implementations/sed/tests/triage-log.md` (committed), Modify: `implementations/sed/tools/exclusions.json` (add proposed entries, status stays draft-pending-owner-confirmation)

**Interfaces:**
- Consumes: everything above. Produces: full-run report + triage dispositions + proposed exclusion additions (documented for owner confirmation at 4e — do NOT silently add).

**Steps:**
- [ ] **Step 1: Full run** — `implementations/sed/tools/run-testsuite.sh --binary implementations/sed/bin/sed --source spike/targets/sed --exclusions implementations/sed/tools/exclusions.json --timeout 120 --json implementations/sed/tests/harness-report.json` (no filter; log totals + passRate).
- [ ] **Step 2: Triage every non-pass** against reference behavior: run the same script against the reference binary (`.reference/build/sed/sed`) — if it fails for reference too → harness/env artifact → proposed exclusion (document reason). If reference passes → our bug → fix or defer-with-owner-note. Record each disposition in `triage-log.md`: script → classification → reference result → disposition → owning task/reason.
- [ ] **Step 3: Known-gap dispositions**: `cmd-l.sh` (no spec for `l`) → proposed exclusion with "spec gap, recorded" reason (do NOT implement — §9); `-l` flag accepted-but-unimplemented surface documented.
- [ ] **Step 4: Re-run full suite after fixes** → final harness-report.json committed; passRate recorded in ledger note (threshold is owner-set at 4e — do not pick one).
- [ ] **Step 5: G1 + G3** green (no regressions).
- [ ] **Step 6: Ledger record** — `--index 11 --mined 0 --verified ... --note "T11 full run: pass X/75 (passRate Y); proposed exclusions: <list>; remaining fails: <list + reasons>"`.
- [ ] **Step 7: Commit** — `test(sed): 4d T11 — full testsuite run, triage log, proposed exclusions (owner confirms at 4e)`.

---

## Task 12: Full corpus record + replay + mapping audit + run close

**Files:**
- Create (gitignored, regenerated): `implementations/sed/tests/corpus/4d-full.jsonl`
- Modify: `spike/runs/phase4/4d-sed/` ledger (close records), this plan file (conformance notes)

**Interfaces:**
- Produces: evidence bundle for run close per wg-implement ("a run without committed reports did not happen" — harness-report.json from T11 + triage-log.md + ledger are the committed evidence; corpus is regenerated, not committed).

**Steps:**
- [ ] **Step 1: Record full corpus** — `npx tsx scripts/characterize.ts record --binary implementations/sed/bin/sed --corpus implementations/sed/tests/corpus/4d-full.jsonl --source-tree spike/targets/sed --timeout 120` → log record count.
- [ ] **Step 2: Replay** — `npx tsx scripts/characterize.ts replay --corpus implementations/sed/tests/corpus/4d-full.jsonl --binary implementations/sed/bin/sed --out implementations/sed/tests/corpus/replay-4d.json` → exit 0 required. Divergences: analyze each (record-shim/env vs real bug); real bug → fix + re-record; spec-problem → under_review + blocked.
- [ ] **Step 3: Generate report** — `npx tsx scripts/characterize.ts report --replay implementations/sed/tests/corpus/replay-4d.json --out implementations/sed/tests/corpus/report-4d.md` (evidence; not committed — regenerate).
- [ ] **Step 4: Mapping audit (E1 proof)** — enumerate all functional spec ids (`ls spike/runs/phase1/sed/specs/impl/ | grep -v -E 'include-|macro-'` + design/ 6) and check each against the Phase→Spec mapping table + ledger notes (mined counts). Every functional spec must be consumed by some task or explicitly exempted with reason (e.g. `utils-fp-name` folded into T10 cleanup group). Produce the audit table as a section in the ledger close note (or `spike/runs/phase4/4d-sed/close-note.md`, committed). Any uncovered functional spec → gap → ledger note + owner decision (do not silently drop).
- [ ] **Step 5: Ledger close** — final `record --index 12` with corpus totals + replay result + audit summary; `checkpoint.ts status` shows all 12 indices recorded.
- [ ] **Step 6: Commit** — `test(sed): 4d T12 — full corpus replay 100%, spec mapping audit, run close` (close-note.md included).

---

## Design Conformance Notes (for owner review)

1. **R1 hard-gate interpretation:** design §5 says "the regex-family corpus must pass fully before continuing to CLI features". Generated-corpus flag pool is extracted from spec markdown and may include `e`/`w` flags that the bare-script driver (T4) cannot execute. This plan therefore splits: T4 gate = unit differential vs reference (100%) + reachable harness subset fully dispositioned — hard gate BEFORE script/CLI build; full generated-corpus replay lands at T7 (G3) when all s/y flags exist. Any regex-caused corpus failure at T7 blocks T8+. **Owner may reject and require corpus replay earlier** (would need T4 driver to fake-skip e/w cases — weakens the gate).
2. **Exclusion flow:** all testsuite exclusions (existing 3 + T11 proposals incl. `cmd-l.sh`) stay `status: draft-pending-owner-confirmation`; owner confirms at 4e registration per design §3.3.
3. **§9 not-doing honored:** no formal checker, no `_handle_long_word` fix (Phase 3 recorded gap), no blind test Q8.
4. **Version/identity:** our binary prints `(wagui-sed) 0.1.0` + "not GNU sed" disclaimer — harness scripts comparing exact GNU version text (`help-version.sh` is already excluded; `distrib.sh` dispositioned at T9 triage if it demands GNU identity strings).
5. **T2 signature sync (post-implementation):** the plan's pre-source T2 pins deviated from the C oracle; the C-faithful implementation won and this plan's Interfaces section was updated in the T2 commit. Key deviations: `ByteBuf` ≙ `struct buffer` and `Line` ≙ `struct line` are separate (not one class); `addBuffer(b, p): number` returns the copy-start offset; `lineCopy(from, to)` arg order follows C; `lineAppend(dst, src, delim)` takes the delimiter byte; `strAppendModified(to, string, type)` takes ONE type param (C enum `replacement_types`, not `{fromType,toType}`); `panic(programName, msg)` + pure `panicMessage(program, msg)`; `initializeMbcs(env = process.env)` injectable for tests; `createLine()` ≙ `line_init`. Growth policy mirrors xpalloc amortization: `newCap = max(needed, 2 * oldCap)`.
6. **T3 signature sync (post-implementation):** AST shapes and module layout deviated from the plan's pre-probe pins; the probe-verified implementation won and this plan's Task 3 Interfaces section was updated in the T3 commit. Key deviations: node kinds are `char/anyChar/group{sub}/alt{branches}/repeat{min,max,body}` (not `literal/any/group{children}`); `normalizeText` + `convertNumber` live in a separate `regex/normalize.ts` (not parse.ts); `convertNumber` returns `{byte, end}` (C `char *result` + consumed-index semantics, value truncates to 0xFF); `normalizeText` takes `{mode, posixlyExtended?}` with modes buffer/replacement/regex and the bracket machine active iff regex+!posixlyExtended; `parseRegex` takes `ParseOptions {extended, posixBasic?}`. ERE anchors are unconditional (RE_CONTEXT_INDEP_ANCHORS, probe-verified); BRE `$`-lookahead mirrors dfa.c `ptr[1 & (ptr[0]=='\\')]` with the left>1 guard.

## Out of Scope

- Official testsuite passRate threshold + baseline registration (owner-set at 4e).
- `l` command implementation (no spec — recorded gap, exclusion candidate).
- Non-sed stores (tabulate etc. closed), Phase 5 languages, formal checker.
- Performance optimization beyond correctness (sed on huge inputs must not quadratic-explode, but no benchmark gate).

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-08-wagui-4d-sed-impl.md`. Two execution options:

**1. Subagent-driven (recommended for 4d):** each task dispatched in a fresh context with the plan + wg-implement playbook; per-task reviewer gate. Rationale: 4d is the largest risk area of Phase 4 (R1 regex semantics); independent review per task catches semantic drift (leftmost-longest, chomped-flag flows, error surfaces) at the cheapest point; the plan pins every interface so fresh contexts stay coherent.

**2. Native (inline):** execute tasks sequentially in this session. Rationale: 4a-4c precedent ran natively and successfully; plan carries full interface pins; lower orchestration cost. Risk: single-context fatigue over 12 tasks × gates.

**Which execution method? And: any rejection of the R1 gate interpretation (Design Conformance Note 1) before execution starts?**