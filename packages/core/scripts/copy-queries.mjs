// Copies non-TS build assets (tree-sitter queries) into dist/.
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
cpSync(join(pkgRoot, "src/facts/queries"), join(pkgRoot, "dist/facts/queries"), {
  recursive: true,
});