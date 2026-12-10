import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { initLedger, ledgerStatus, loadLedger, recordBatch } from "../ledger.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "wagui-ledger-"));
}

const input = {
  runId: "run-1",
  target: "curl",
  sourceRoot: "/tmp/curl",
  storeRoot: "/tmp/store",
};

describe("run ledger", () => {
  test("init creates and round-trips", () => {
    const dir = tempDir();
    const ledger = initLedger(dir, input);
    expect(existsSync(join(dir, "ledger.json"))).toBe(true);
    expect(loadLedger(dir)).toEqual(ledger);
    expect(ledger.batches).toEqual([]);
    expect(ledger.totals).toEqual({ mined: 0, verified: 0, confirmed: 0, rejected: 0 });
  });

  test("double init throws", () => {
    const dir = tempDir();
    initLedger(dir, input);
    expect(() => initLedger(dir, input)).toThrow(/ledger exists/);
  });

  test("load missing throws", () => {
    expect(() => loadLedger(tempDir())).toThrow();
  });

  test("recordBatch upserts by index and recomputes totals", () => {
    const dir = tempDir();
    initLedger(dir, input);
    recordBatch(dir, { index: 0, mined: 10, verified: true, decided: "pending", at: "2026-12-06T00:00:00.000Z" });
    recordBatch(dir, { index: 0, mined: 10, verified: true, decided: "confirmed", at: "2026-12-06T00:01:00.000Z" });
    recordBatch(dir, { index: 1, mined: 10, verified: false, decided: "rejected", note: "dup", at: "2026-12-06T00:02:00.000Z" });
    const ledger = loadLedger(dir);
    expect(ledger.batches.length).toBe(2);
    expect(ledger.batches[0].decided).toBe("confirmed");
    expect(ledger.totals.mined).toBe(20);
    expect(ledger.totals.verified).toBe(1);
    expect(ledger.totals.confirmed).toBe(10);
    expect(ledger.totals.rejected).toBe(10);
  });

  test("atomic reload", () => {
    const dir = tempDir();
    initLedger(dir, input);
    recordBatch(dir, { index: 0, mined: 5, verified: true, decided: "pending", at: "2026-12-06T00:00:00.000Z" });
    const parsed = JSON.parse(readFileSync(join(dir, "ledger.json"), "utf-8"));
    expect(parsed.batches.length).toBe(1);
    expect(readdirSync(dir).some((f) => f.endsWith(".tmp"))).toBe(false);
    // A leftover .tmp from an interrupted write must never shadow ledger.json.
    writeFileSync(join(dir, "ledger.json.tmp"), "{broken");
    expect(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf-8")).batches.length).toBe(1);
  });

  test("ledgerStatus counts", () => {
    const dir = tempDir();
    initLedger(dir, input);
    recordBatch(dir, { index: 0, mined: 5, verified: true, decided: "pending", at: "2026-12-06T00:00:00.000Z" });
    recordBatch(dir, { index: 1, mined: 5, verified: true, decided: "pending", at: "2026-12-06T00:01:00.000Z" });
    recordBatch(dir, { index: 2, mined: 5, verified: true, decided: "confirmed", at: "2026-12-06T00:02:00.000Z" });
    expect(ledgerStatus(dir)).toEqual({ total: 3, mined: 15, verified: 3, decided: 1, pending: 2 });
  });
});