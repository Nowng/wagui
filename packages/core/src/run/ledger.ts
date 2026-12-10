/**
 * Run checkpoint ledger: makes a reverse-engineering run resumable.
 *
 * One `<dir>/ledger.json` records, per mining batch, what was mined, whether
 * the citation gate passed, and the human's decision. Writes are atomic
 * (tmp + rename, same pattern as SpecStore), so a crash mid-write can never
 * leave an unparseable ledger behind.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type BatchRecord = {
  index: number;
  mined: number;
  verified: boolean;
  decided: "pending" | "confirmed" | "rejected";
  note?: string;
  at: string;
};

export type RunLedger = {
  runId: string;
  target: string;
  sourceRoot: string;
  storeRoot: string;
  planPath?: string;
  createdAt: string;
  updatedAt: string;
  batches: BatchRecord[];
  totals: { mined: number; verified: number; confirmed: number; rejected: number };
};

export type LedgerInput = {
  runId: string;
  target: string;
  sourceRoot: string;
  storeRoot: string;
  planPath?: string;
};

function ledgerPath(dir: string): string {
  return join(dir, "ledger.json");
}

function recomputeTotals(batches: BatchRecord[]): RunLedger["totals"] {
  return {
    mined: batches.reduce((sum, b) => sum + b.mined, 0),
    verified: batches.filter((b) => b.verified).length,
    confirmed: batches
      .filter((b) => b.decided === "confirmed")
      .reduce((sum, b) => sum + b.mined, 0),
    rejected: batches
      .filter((b) => b.decided === "rejected")
      .reduce((sum, b) => sum + b.mined, 0),
  };
}

function persist(dir: string, ledger: RunLedger): void {
  const path = ledgerPath(dir);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(ledger, null, 2) + "\n", "utf-8");
  renameSync(tmp, path);
}

export function initLedger(dir: string, input: LedgerInput): RunLedger {
  if (existsSync(ledgerPath(dir))) {
    throw new Error("ledger exists: " + dir);
  }
  const now = new Date().toISOString();
  const ledger: RunLedger = {
    ...input,
    createdAt: now,
    updatedAt: now,
    batches: [],
    totals: { mined: 0, verified: 0, confirmed: 0, rejected: 0 },
  };
  persist(dir, ledger);
  return ledger;
}

export function loadLedger(dir: string): RunLedger {
  const path = ledgerPath(dir);
  if (!existsSync(path)) {
    throw new Error("ledger not found: " + dir);
  }
  return JSON.parse(readFileSync(path, "utf-8")) as RunLedger;
}

export function recordBatch(dir: string, record: BatchRecord): RunLedger {
  const ledger = loadLedger(dir);
  const at = ledger.batches.findIndex((b) => b.index === record.index);
  if (at >= 0) {
    ledger.batches[at] = record;
  } else {
    ledger.batches.push(record);
  }
  ledger.batches.sort((a, b) => a.index - b.index);
  ledger.totals = recomputeTotals(ledger.batches);
  ledger.updatedAt = new Date().toISOString();
  persist(dir, ledger);
  return ledger;
}

export function ledgerStatus(dir: string): {
  total: number;
  mined: number;
  verified: number;
  decided: number;
  pending: number;
} {
  const ledger = loadLedger(dir);
  const decided = ledger.batches.filter((b) => b.decided !== "pending").length;
  return {
    total: ledger.batches.length,
    mined: ledger.totals.mined,
    verified: ledger.totals.verified,
    decided,
    pending: ledger.batches.length - decided,
  };
}