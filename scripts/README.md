# wagui toolchain scripts

## `setup.sh`

Fresh-machine setup. Idempotent — safe to re-run at any time.

1. Checks prerequisites: `node` ≥ 20, `python3` (stdlib-only extractor — no venv needed), and `pnpm` (falls back to `npm`).
2. `pnpm install` — installs workspace deps including the native tree-sitter grammar builds.
3. `pnpm build` — compiles core + MCP server to `packages/*/dist`.
4. Smoke-runs `extractors/python/extract.py` on the system `python3`.

Run: `bash scripts/setup.sh` (or `pnpm setup`).

## `verify-env.sh`

Post-setup environment check. Exits nonzero with a specific message per failed check:

- `node -v` ≥ 20
- all seven tree-sitter grammar packages resolve from `packages/core` (proves native builds are present)
- `python3 extractors/python/extract.py` runs (stdlib-only; no venv)
- `packages/core/dist/index.js` and `packages/mcp/dist/index.js` exist

Run: `bash scripts/verify-env.sh` (or `pnpm verify:env`).

## `python/requirements.txt`

The Python manifest for wagui. Currently a commented placeholder — the fact
extractor (`extractors/python/extract.py`) is stdlib-only, so `setup.sh`
creates no venv. Future tool adapters add their dependencies here and should
re-enable venv handling in `setup.sh`.

## Verified versions

Recorded from the clean-state run on 2026-12-06:

- Node.js: v22.22.1
- Python: 3.14.4 (system, stdlib-only)
- pnpm: 12.26.0

To re-verify from a clean state:

```bash
rm -rf node_modules packages/*/node_modules
bash scripts/setup.sh
bash scripts/verify-env.sh
```