#!/usr/bin/env tsx
/**
 * Run checkpoint ledger CLI.
 *
 * Usage:
 *   tsx spike/scripts/checkpoint.ts init <dir> --run-id ID --target T --source-root P --store-root P [--plan <path>]
 *   tsx spike/scripts/checkpoint.ts record <dir> --index N --mined N --verified <true|false> --decided <pending|confirmed|rejected> [--note TEXT]
 *   tsx spike/scripts/checkpoint.ts status <dir>
 *
 * See packages/core/src/run/ledger.ts. `init` on an existing ledger fails
 * loudly ("ledger exists") — resume via `status` instead of re-initializing.
 * Exit 2 on missing/invalid args.
 */
import {
  initLedger,
  ledgerStatus,
  recordBatch,
} from "../../packages/core/src/index.js";

const [sub, dir, ...rest] = process.argv.slice(2);

function arg(name: string): string | undefined {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
}

if (!sub || !dir || !["init", "record", "status"].includes(sub)) {
  console.error(
    "usage: checkpoint.ts <init|record|status> <dir> [--run-id --target --source-root --store-root --plan | --index --mined --verified --decided --note]",
  );
  process.exit(2);
}

if (sub === "init") {
  const runId = arg("--run-id");
  const target = arg("--target");
  const sourceRoot = arg("--source-root");
  const storeRoot = arg("--store-root");
  if (!runId || !target || !sourceRoot || !storeRoot) {
    console.error(
      "usage: checkpoint.ts init <dir> --run-id ID --target T --source-root P --store-root P [--plan <path>]",
    );
    process.exit(2);
  }
  const ledger = initLedger(dir, { runId, target, sourceRoot, storeRoot, planPath: arg("--plan") });
  console.log(JSON.stringify(ledger, null, 2));
} else if (sub === "record") {
  const index = Number(arg("--index"));
  const mined = Number(arg("--mined"));
  const verified = arg("--verified");
  const decided = arg("--decided");
  if (
    Number.isNaN(index) ||
    Number.isNaN(mined) ||
    (verified !== "true" && verified !== "false") ||
    !decided ||
    !["pending", "confirmed", "rejected"].includes(decided)
  ) {
    console.error(
      "usage: checkpoint.ts record <dir> --index N --mined N --verified <true|false> --decided <pending|confirmed|rejected> [--note TEXT]",
    );
    process.exit(2);
  }
  const ledger = recordBatch(dir, {
    index,
    mined,
    verified: verified === "true",
    decided: decided as "pending" | "confirmed" | "rejected",
    note: arg("--note"),
    at: new Date().toISOString(),
  });
  console.log(JSON.stringify(ledger, null, 2));
} else {
  console.log(JSON.stringify(ledgerStatus(dir), null, 2));
}