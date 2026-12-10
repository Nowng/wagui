#!/usr/bin/env bash
# run-testsuite.sh — dejagnu-free harness for the official GNU sed testsuite
# (Phase 4a, design §3.1). Runs each <source>/testsuite/*.sh in an isolated tmp
# cwd with a PATH shim pointing `sed` at --binary, classifies results, emits a
# JSON report (stdout + optional --json file).
#
# Usage: run-testsuite.sh --binary PATH [--source DIR] [--json OUT]
#                         [--filter PATTERNS] [--timeout SEC] [--exclusions FILE]
#   --binary PATH    candidate sed binary (pinned reference or implementation)
#   --source DIR     sed source tree (default <repo>/spike/targets/sed)
#   --json OUT       also write the JSON report to OUT
#   --filter PATTERNS comma-separated bash-glob patterns on script basenames
#                    (e.g. 'backref-anchor.sh,8bit.sh'); brace alternation is
#                    NOT expanded by bash [[ == ]] — do not use {a,b}
#   --timeout SEC    per-script timeout via coreutils timeout (default 30)
#   --exclusions FILE exclusions.json: listed scripts still RUN (actual
#                    classification kept in perScript) but count as `excluded`
#                    — never in failures/errors — and are subtracted from the
#                    passRate denominator. Scripts that are excluded yet actually
#                    pass are reported in `excludedButPassed` (drift guard).
#
# Exclusion rules live in exclusions.json itself (design §3.3 / R3): a script
# is an exclusion candidate only if it fails (fail/error/timeout) on BOTH the
# pinned reference and the system sed; system-only failures are version
# behavior and must stay visible as failures.
#
# Classification: exit 0=pass, 77=skip, 99=error, 124=error (timeout),
# other nonzero=fail; output containing "set-up failure" reclassifies fail→error.
# Progress goes to stderr; stdout is the JSON report only.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
BIN=""
SOURCE="$REPO/spike/targets/sed"
JSON_OUT=""
FILTER=""
TIMEOUT=30
EXCLUSIONS=""

while [ $# -gt 0 ]; do
  case "$1" in
    --binary)  BIN="${2:?--binary needs a PATH}"; shift 2 ;;
    --source)  SOURCE="${2:?--source needs a DIR}"; shift 2 ;;
    --json)    JSON_OUT="${2:?--json needs a PATH}"; shift 2 ;;
    --filter)  FILTER="${2:?--filter needs PATTERNS}"; shift 2 ;;
    --timeout) TIMEOUT="${2:?--timeout needs SEC}"; shift 2 ;;
    --exclusions) EXCLUSIONS="${2:?--exclusions needs a FILE}"; shift 2 ;;
    *) echo "error: unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$BIN" ] || { echo "error: --binary is required" >&2; exit 2; }
[ -x "$BIN" ] || BIN="$(command -v "$BIN" 2>/dev/null || true)"
[ -n "$BIN" ] && [ -x "$BIN" ] || { echo "error: binary not executable: $BIN" >&2; exit 2; }
BIN="$(cd "$(dirname "$BIN")" && pwd)/$(basename "$BIN")"
[ -d "$SOURCE/testsuite" ] || { echo "error: no testsuite dir under source: $SOURCE" >&2; exit 2; }

# load exclusion names (newline-separated); fail loudly on missing/broken file
EXCL_NAMES=""
if [ -n "$EXCLUSIONS" ]; then
  [ -f "$EXCLUSIONS" ] || { echo "error: exclusions file not found: $EXCLUSIONS" >&2; exit 2; }
  EXCL_NAMES="$(node -e '
try {
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (!Array.isArray(j.entries)) throw new Error("no entries array");
  console.log(j.entries.map(e => e.script).join("\n"));
} catch (e) { console.error("error: bad exclusions JSON: " + e.message); process.exit(2); }' "$EXCLUSIONS")" || exit 2
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
RESULTS="$WORK/results"; mkdir -p "$RESULTS"

# sedVersion: first --version line normalized to "(GNU sed) X.Y" (argv[0] prefix stripped)
SED_VERSION="$("$BIN" --version 2>/dev/null | head -n1 | grep -o '([^)]*) [0-9.]*' || true)"
[ -n "$SED_VERSION" ] || SED_VERSION="$("$BIN" --version 2>/dev/null | head -n1)"
STARTED_AT="$(date -u +%FT%TZ)"

# enumerate (optionally filtered) script basenames
IFS=$'\n' SCRIPTS=( $(find "$SOURCE/testsuite" -maxdepth 1 -name '*.sh' -printf '%f\n' | sort) )
if [ -n "$FILTER" ]; then
  IFS=',' read -ra PATS <<< "$FILTER"
  FILTERED=()
  for name in "${SCRIPTS[@]}"; do
    for pat in "${PATS[@]}"; do
      # shellcheck disable=SC2053
      if [[ $name == $pat ]]; then FILTERED+=("$name"); break; fi
    done
  done
  SCRIPTS=("${FILTERED[@]}")
fi
[ "${#SCRIPTS[@]}" -gt 0 ] || { echo "error: no test scripts matched" >&2; exit 2; }

for name in "${SCRIPTS[@]}"; do
  script="$SOURCE/testsuite/$name"
  wdir="$WORK/wd/$name"; mkdir -p "$wdir"
  shim="$WORK/shim"; mkdir -p "$shim"
  ln -sf "$BIN" "$shim/sed"

  start_ms="$(date +%s%3N)"
  ( cd "$wdir" && srcdir="$SOURCE" abs_top_srcdir="$SOURCE" abs_top_builddir="$wdir" PATH="$shim:$PATH" \
      timeout "$TIMEOUT" sh "$script" ) >"$WORK/$name.out" 2>&1
  ec=$?
  end_ms="$(date +%s%3N)"
  dur=$(( end_ms - start_ms ))

  if [ "$ec" -eq 0 ]; then class=pass
  elif [ "$ec" -eq 77 ]; then class=skip
  elif [ "$ec" -eq 99 ] || [ "$ec" -eq 124 ]; then class=error
  elif grep -q 'set-up failure' "$WORK/$name.out" 2>/dev/null; then class=error
  else class=fail
  fi

  printf '%s\t%s\t%s\t%s\n' "$name" "$class" "$ec" "$dur" >> "$RESULTS/all.tsv"
  if [ "$class" = fail ] || [ "$class" = error ]; then
    tail -c 400 "$WORK/$name.out" > "$RESULTS/$name.tail"
  fi
  rm -rf "$wdir" "$WORK/$name.out"
  echo "[$class] $name (exit $ec, ${dur}ms)" >&2
done

JSON="$(RESULTS="$RESULTS" node -e '
const fs = require("fs");
const path = require("path");
const [binary, sedVersion, sourceTree, startedAt, timeoutStr, exclNamesArg] = process.argv.slice(1);
const resultsDir = process.env.RESULTS;
const exclSet = new Set((exclNamesArg || "").split("\n").filter(Boolean));
const rows = fs.readFileSync(path.join(resultsDir, "all.tsv"), "utf8")
  .split("\n").filter(Boolean).map(l => l.split("\t"));
const perScript = rows.map(([name, classification, exitCode, durationMs]) => {
  const e = { name, classification, exitCode: Number(exitCode), durationMs: Number(durationMs) };
  const tailFile = path.join(resultsDir, name + ".tail");
  if (fs.existsSync(tailFile)) e.outputTail = fs.readFileSync(tailFile, "utf8");
  return e;
}).sort((a, b) => a.name.localeCompare(b.name));
// excluded scripts still ran (actual classification in perScript) but are
// tallied separately and never enter failures/errors
const ranNames = new Set(rows.map(r => r[0]));
for (const n of exclSet) if (!ranNames.has(n)) console.error("warning: exclusions entry did not run: " + n);
const active = rows.filter(r => !exclSet.has(r[0]));
const isExcl = c => exclSet.has(c[0]);
const count = c => active.filter(r => r[1] === c).length;
const names = c => active.filter(r => r[1] === c).map(r => r[0]);
const total = rows.length;
const excluded = rows.filter(isExcl).length;
const skipped = count("skip");
const denom = total - excluded - skipped;
const excludedButPassed = rows.filter(r => isExcl(r) && r[1] === "pass").map(r => r[0]);
const report = {
  binary, sedVersion, sourceTree, startedAt, timeout: Number(timeoutStr),
  total,
  pass: count("pass"), fail: count("fail"), error: count("error"), skipped, excluded,
  passRate: denom > 0 ? Math.round((count("pass") / denom) * 1e6) / 1e6 : 0,
  failures: names("fail"), errors: names("error"), skippedList: names("skip"),
  excludedButPassed,
  perScript,
};
console.log(JSON.stringify(report, null, 2));
' "$BIN" "$SED_VERSION" "$SOURCE" "$STARTED_AT" "$TIMEOUT" "$EXCL_NAMES")"

printf '%s\n' "$JSON"
if [ -n "$JSON_OUT" ]; then
  printf '%s\n' "$JSON" > "$JSON_OUT"
fi