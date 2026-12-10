#!/usr/bin/env bash
# wagui environment verifier: checks node version, tree-sitter grammar
# resolution, the Python fact extractor (system python3, stdlib-only — no
# venv), and the built packages. Exits nonzero on the first failure with a
# specific message per check.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

# --- 1. node >= 20 -----------------------------------------------------------

command -v node >/dev/null 2>&1 || fail "node not found (install Node.js >= 20)"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || fail "node >= 20 required, found $(node -v)"
echo "OK: node $(node -v)"

# --- 2. tree-sitter grammars resolve (native builds present) -----------------
# Run from packages/core: pnpm's isolated node_modules puts the grammar
# packages there, not at the repo root.
(cd packages/core && node -e '
const langs = ["c", "cpp", "javascript", "typescript", "python", "go", "java"];
for (const lang of langs) {
  try {
    require("tree-sitter-" + lang);
  } catch (e) {
    console.error("tree-sitter-" + lang + ": " + e.message);
    process.exit(1);
  }
}
') || fail "tree-sitter grammar packages do not resolve (run scripts/setup.sh)"
echo "OK: tree-sitter grammars resolve"

# --- 3. Python extractor works (stdlib-only, system python3; no venv) ---------

command -v python3 >/dev/null 2>&1 || fail "python3 not found (required by extractors/python/extract.py, stdlib-only)"
echo '{"repoRoot":".","files":[]}' | python3 extractors/python/extract.py >/dev/null 2>&1 \
  || fail "python3 extractors/python/extract.py failed to run"
echo "OK: python extractor ($(python3 --version 2>&1), stdlib-only, no venv needed)"

# --- 4. Built MCP server present ----------------------------------------------

[ -f packages/mcp/dist/index.js ] || fail "packages/mcp/dist/index.js missing (run scripts/setup.sh or pnpm build)"
[ -f packages/core/dist/index.js ] || fail "packages/core/dist/index.js missing (run scripts/setup.sh or pnpm build)"
echo "OK: core and MCP server builds present"

echo ""
echo "Environment verified."