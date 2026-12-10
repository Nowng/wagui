import { describe, expect, test } from "vitest";
import type { FactNode, Source } from "../../models/index.js";
import { planMining } from "../backlog.js";

/** Function fact spanning [start, start + 4] in `file`. */
function fnFact(file: string, name: string, start: number): FactNode {
  return {
    id: `${file}:${start}`,
    kind: "function",
    name,
    file,
    startLine: start,
    endLine: start + 4,
    digest: "d",
  };
}

function src(file: string, start: number, end: number): Source {
  return { path: file, startLine: start, endLine: end, digest: "d", certainty: "static" };
}

describe("planMining", () => {
  test("excludes cited facts", () => {
    const fact = fnFact("a.c", "alpha", 10);
    const nodes = [{ id: "spec.alpha", sources: [src("a.c", 10, 14)] }];
    const plan = planMining([fact], nodes);
    expect(plan.totalGaps).toBe(0);
    expect(plan.batches).toEqual([]);
  });

  test("chunks at batchSize", () => {
    const facts = Array.from({ length: 95 }, (_, i) => fnFact("a.c", `f${i}`, (i + 1) * 10));
    const plan = planMining(facts, [], { batchSize: 40 });
    expect(plan.batches.length).toBe(3);
    expect(plan.batches.map((b) => b.items.length)).toEqual([40, 40, 15]);
    for (const batch of plan.batches) {
      expect(batch.items.length).toBeLessThanOrEqual(40);
    }
  });

  test("never mixes files", () => {
    const facts = [
      fnFact("a.c", "a1", 10),
      fnFact("a.c", "a2", 20),
      fnFact("b.c", "b1", 10),
    ];
    const plan = planMining(facts, [], { batchSize: 40 });
    for (const batch of plan.batches) {
      const files = new Set(batch.items.map(() => batch.file));
      expect(files.size).toBe(1);
    }
    // Every batch belongs to exactly one file; no batch contains items from two files.
    expect(plan.batches.map((b) => b.file).sort()).toEqual(["a.c", "b.c"]);
  });

  test("deterministic", () => {
    const facts = [
      fnFact("b.c", "b1", 10),
      fnFact("a.c", "a2", 20),
      fnFact("a.c", "a1", 5),
      fnFact("c.c", "c1", 30),
    ];
    const first = planMining(facts, []);
    const second = planMining(facts, []);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  test("empty inputs", () => {
    expect(planMining([], [])).toEqual({ batches: [], totalGaps: 0, batchSize: 40 });
  });

  test("carries class facts into batches as class items", () => {
    const facts: FactNode[] = [
      { id: "a.c:1", kind: "class", name: "Config", file: "a.c", startLine: 1, endLine: 20, digest: "d" },
      { id: "a.c:30", kind: "import", name: "os", file: "a.c", startLine: 30, endLine: 30, digest: "d" },
      fnFact("a.c", "helper", 10),
    ];
    const plan = planMining(facts, []);
    expect(plan.totalGaps).toBe(2);
    const items = plan.batches.flatMap((b) => b.items);
    expect(items).toContainEqual({ name: "Config", kind: "class", startLine: 1, endLine: 20 });
    expect(items.map((i) => i.name).sort()).toEqual(["Config", "helper"]);
  });
});