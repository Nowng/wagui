import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendEvent, readEvents } from "../events.js";

let dir: string;
let log: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wagui-events-"));
  log = join(dir, "events.jsonl");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("event log", () => {
  it("appends and reads events in order", () => {
    appendEvent(log, { at: "2026-12-06", specId: "req.a", action: "create", by: "agent" });
    appendEvent(log, { at: "2026-12-06", specId: "req.a", action: "transition", by: "human", from: "generated", to: "under_review" });
    const events = readEvents(log);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ specId: "req.a", action: "transition", from: "generated", to: "under_review" });
  });

  it("creates missing parent directories", () => {
    const nested = join(dir, "deep", "events.jsonl");
    appendEvent(nested, { at: "2026-12-06", specId: "req.b", action: "create", by: "agent" });
    expect(readEvents(nested)).toHaveLength(1);
  });

  it("returns an empty list for a missing file", () => {
    expect(readEvents(join(dir, "nope.jsonl"))).toEqual([]);
  });

  it("throws with the line number on a malformed line", () => {
    appendEvent(log, { at: "2026-12-06", specId: "req.a", action: "create", by: "agent" });
    writeFileSync(log, "not json\n", { flag: "a" });
    expect(() => readEvents(log)).toThrow(/line 2/);
  });
});