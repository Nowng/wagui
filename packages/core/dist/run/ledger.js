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
function ledgerPath(dir) {
    return join(dir, "ledger.json");
}
function recomputeTotals(batches) {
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
function persist(dir, ledger) {
    const path = ledgerPath(dir);
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(ledger, null, 2) + "\n", "utf-8");
    renameSync(tmp, path);
}
export function initLedger(dir, input) {
    if (existsSync(ledgerPath(dir))) {
        throw new Error("ledger exists: " + dir);
    }
    const now = new Date().toISOString();
    const ledger = {
        ...input,
        createdAt: now,
        updatedAt: now,
        batches: [],
        totals: { mined: 0, verified: 0, confirmed: 0, rejected: 0 },
    };
    persist(dir, ledger);
    return ledger;
}
export function loadLedger(dir) {
    const path = ledgerPath(dir);
    if (!existsSync(path)) {
        throw new Error("ledger not found: " + dir);
    }
    return JSON.parse(readFileSync(path, "utf-8"));
}
export function recordBatch(dir, record) {
    const ledger = loadLedger(dir);
    const at = ledger.batches.findIndex((b) => b.index === record.index);
    if (at >= 0) {
        ledger.batches[at] = record;
    }
    else {
        ledger.batches.push(record);
    }
    ledger.batches.sort((a, b) => a.index - b.index);
    ledger.totals = recomputeTotals(ledger.batches);
    ledger.updatedAt = new Date().toISOString();
    persist(dir, ledger);
    return ledger;
}
export function ledgerStatus(dir) {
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
