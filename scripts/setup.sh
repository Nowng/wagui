#!/usr/bin/env bash
# wagui fresh-machine setup: npm workspace deps + build.
# Idempotent — safe to re-run at any time.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# --- 1. prerequisites ------------------------------------------------------

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: node not found. Install Node.js >= 20 (https://nodejs.org)." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERROR: node >= 20 required, found $(node -v)." >&2
  exit 1
fi

# The Python fact extractor (extractors/python/extract.py) is stdlib-only
# (ast/hashlib/json/os/sys) and runs on the system python3 — no venv needed.
if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 not found. Install Python 3 (>= 3.10) — required by the Python fact extractor (stdlib-only; no venv)." >&2
  exit 1
fi

# --- 2. npm dependencies ---------------------------------------------------

if command -v pnpm >/dev/null 2>&1; then
  echo "==> pnpm install"
  pnpm install
else
  if command -v npm >/dev/null 2>&1; then
    echo "==> pnpm not found; falling back to npm install"
    npm install
  else
    echo "ERROR: neither pnpm nor npm found. Install pnpm (https://pnpm.io)." >&2
    exit 1
  fi
fi

# --- 3. Build TypeScript packages (core + MCP server dist) -----------------

echo "==> pnpm build"
pnpm build

# --- 4. Python extractor check ---------------------------------------------

# No venv: the extractor is stdlib-only (see step 1). Just confirm it runs.
if echo '{"repoRoot":".","files":[]}' | python3 extractors/python/extract.py >/dev/null 2>&1; then
  echo "==> python extractor OK (stdlib-only, no venv needed)"
else
  echo "ERROR: python3 extractors/python/extract.py failed to run." >&2
  exit 1
fi

echo ""
echo "Setup complete. Next step: bash scripts/verify-env.sh"