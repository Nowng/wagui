import { describe, it, expect } from "vitest";
import { sampleForReview } from "../fidelity.js";

const node = (id: string, path: string) => ({ id, sources: [{ path }] });
const a = Array.from({ length: 30 }, (_, i) => node(`a${i}`, "src/parse.c"));
const b = Array.from({ length: 30 }, (_, i) => node(`b${i}`, "src/util.c"));
const all = [...a, ...b];

describe("sampleForReview", () => {
  it("defaults to 10% with a floor of 20", () => {
    expect(sampleForReview(all).requested).toBe(20);
    expect(sampleForReview(all).ids).toHaveLength(20);
    expect(sampleForReview(Array.from({ length: 500 }, (_, i) => node(`n${i}`, "x.c"))).requested).toBe(50);
  });
  it("is deterministic for a fixed seed", () => {
    const r1 = sampleForReview(all, { sample: 10, seed: "s1" });
    const r2 = sampleForReview(all, { sample: 10, seed: "s1" });
    expect(r1.ids).toEqual(r2.ids);
  });
  it("differs across seeds", () => {
    const r1 = sampleForReview(all, { sample: 10, seed: "s1" }).ids;
    const r2 = sampleForReview(all, { sample: 10, seed: "s2" }).ids;
    expect(r1).not.toEqual(r2);
  });
  it("stratifies evenly across modules", () => {
    const ids = sampleForReview(all, { sample: 10, seed: "s" }).ids;
    const inA = ids.filter((i) => i.startsWith("a")).length;
    expect(inA).toBe(5);
  });
  it("handles empty input and sample 0", () => {
    expect(sampleForReview([]).ids).toEqual([]);
    expect(sampleForReview(all, { sample: 0 }).ids).toEqual([]);
  });
  it("caps at population size", () => {
    expect(sampleForReview(all, { sample: 1000 }).ids).toHaveLength(all.length);
  });
});