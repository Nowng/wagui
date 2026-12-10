#!/usr/bin/env bash
# build-reference.sh — pinned GNU sed reference build (Phase 4a, design §3.1)
#
# VPATH-builds the GNU sed source tree (default: spike/targets/sed, gitignored
# local checkout) into implementations/sed/.reference/build/, and writes a
# provenance fingerprint to implementations/sed/.reference/fingerprint.json.
#
# Usage: build-reference.sh [--source DIR] [--force]
#   --source DIR  sed source tree (default <repo>/spike/targets/sed)
#   --force       rebuild even if fingerprint says up to date
#
# Idempotent: skips rebuild when fingerprint.json parses and its binarySha256
# matches the current binary. Exit: 0 ok/skipped, 1 build error, 2 usage error.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SRC="$REPO/spike/targets/sed"
OUT="$REPO/implementations/sed/.reference"
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --source) SRC="${2:?--source needs a DIR}"; shift 2 ;;
    --force)  FORCE=1; shift ;;
    *) echo "error: unknown argument: $1" >&2; exit 2 ;;
  esac
done

BIN="$OUT/build/sed/sed"
FP="$OUT/fingerprint.json"

# --- idempotence: fingerprint parseable AND binary sha matches → skip ---
if [ "$FORCE" -eq 0 ] && [ -x "$BIN" ] && [ -f "$FP" ]; then
  CUR_SHA="$(sha256sum "$BIN" | cut -d' ' -f1)"
  FP_SHA="$(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).binarySha256||"")}catch(e){console.log("")}' "$FP")"
  if [ -n "$FP_SHA" ] && [ "$CUR_SHA" = "$FP_SHA" ]; then
    echo "up to date, skipping (use --force)"
    exit 0
  fi
fi

# --- build ---
[ -x "$SRC/configure" ] || { echo "error: no executable configure in source tree: $SRC" >&2; exit 1; }

mkdir -p "$OUT/build"
cd "$OUT/build"
"$SRC/configure" --quiet || { echo "error: configure failed" >&2; exit 1; }
make -j"$(nproc)"        || { echo "error: make failed" >&2; exit 1; }
[ -x "$BIN" ] || { echo "error: binary not produced at $BIN" >&2; exit 1; }

# --- fingerprint ---
SED_VERSION="$("$BIN" --version | head -n1 | grep -o '([^)]*) [0-9.]*' || true)"
[ -n "$SED_VERSION" ] || SED_VERSION="$("$BIN" --version | head -n1)"  # fallback: whole first line
GCC_VERSION="$(gcc --version | head -n1)"
BINARY_SHA="$(sha256sum "$BIN" | cut -d' ' -f1)"
BUILT_AT="$(date -u +%FT%TZ)"
SRC_ABS="$(cd "$SRC" && pwd)"

node -e '
const fs = require("fs");
const fp = {
  sedVersion: process.argv[2],
  sourceTree: process.argv[3],
  configureFlags: ["--quiet"],
  builtAt: process.argv[4],
  gcc: process.argv[5],
  binarySha256: process.argv[6],
};
fs.writeFileSync(process.argv[1], JSON.stringify(fp, null, 2) + "\n");
' "$FP" "$SED_VERSION" "$SRC_ABS" "$BUILT_AT" "$GCC_VERSION" "$BINARY_SHA"

echo "reference build OK: $BIN ($SED_VERSION)"