/**
 * Regenerate golden/verilog.json from golden-verilog.v.
 * Run: cd packages/core && npx tsx src/facts/__tests__/fixtures/langs/golden-verilog.ts
 */
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractFacts, LANGUAGE_REGISTRY } from "../../../languages.js";

const here = dirname(fileURLToPath(import.meta.url));
// Parent of the wagui repo — matches the `wagui/...` file prefix in the
// existing golden JSONs. golden-master.test.ts does not compare `file`.
const repoRoot = resolve(here, "../../../../../../../../");
const fixturePath = resolve(here, "golden-verilog.v");

const facts = extractFacts(fixturePath, repoRoot, LANGUAGE_REGISTRY.verilog);
const golden = {
  language: "verilog",
  fixture: "golden-verilog.v",
  factCount: facts.length,
  facts,
};
const outPath = resolve(here, "golden/verilog.json");
writeFileSync(outPath, JSON.stringify(golden, null, 2) + "\n");
console.log(`wrote ${outPath} (${facts.length} facts)`);