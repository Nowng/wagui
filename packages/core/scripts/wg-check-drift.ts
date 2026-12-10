// wg-check-drift — CI gate: compare a spec store's citations against a fresh scan.
// Usage: pnpm exec tsx scripts/wg-check-drift.ts <storeRoot> <sourceRoot> <factsPath>
// Exit codes: 0 = no drift, 1 = drift found, 2 = usage/runtime error (message on stderr).
import { SpecStore, scanRepo, loadFacts, checkDrift } from "../src/index.js";

const [storeRoot, sourceRoot, factsPath] = process.argv.slice(2);

if (!storeRoot || !sourceRoot || !factsPath) {
  process.stderr.write("usage: wg-check-drift <storeRoot> <sourceRoot> <factsPath>\n");
  process.exit(2);
}

try {
  const store = SpecStore.open(storeRoot, { sourceRoot });
  scanRepo({ repoRoot: sourceRoot, outPath: factsPath, incremental: true });
  const facts = loadFacts(factsPath).facts;
  const report = checkDrift(
    store.list().map((f) => f.node),
    facts,
    sourceRoot,
  );
  process.stdout.write(
    JSON.stringify(
      {
        clean: report.clean,
        unverifiableIds: report.unverifiableIds,
        drift: report.drift,
        summary: {
          clean: report.clean,
          unverifiable: report.unverifiableIds.length,
          driftCount: report.drift.length,
        },
      },
      null,
      2,
    ) + "\n",
  );
  process.exitCode = report.drift.length ? 1 : 0;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}