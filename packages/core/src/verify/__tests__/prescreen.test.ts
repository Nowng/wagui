import { describe, expect, test } from "vitest";
import type { Source, SpecNode } from "../../models/spec.js";
import { renderPrescreenReport } from "../prescreen.js";

function src(path: string, start: number, end: number): Source {
  return { path, startLine: start, endLine: end, digest: "d", certainty: "static" };
}

function node(id: string, opts: Partial<SpecNode> & { sources?: Source[] }): SpecNode {
  return {
    id,
    type: "impl-note",
    ears: null,
    status: "under_review",
    nature: "technical",
    origin: "inferred",
    confidence: 0.7,
    title: opts.title ?? `Title of ${id}`,
    sources: opts.sources ?? [],
    edges: [],
    review: [],
    ...opts,
  };
}

describe("renderPrescreenReport", () => {
  test("renders every item with evidence", () => {
    const nodes = [
      node("a.one", { title: "First thing", sources: [src("m.c", 10, 20)] }),
      node("a.two", {
        title: "Second thing",
        sources: [src("m.c", 30, 40), src("m.h", 5, 6)],
      }),
    ];
    const out = renderPrescreenReport(nodes);
    expect(out).toContain("a.one");
    expect(out).toContain("a.two");
    expect(out).toContain("m.c:10-20");
    expect(out).toContain("m.c:30-40, m.h:5-6");
    expect(out.match(/- \[ \]/g)?.length).toBe(2);
  });

  test("unknown nodes are kept", () => {
    const out = renderPrescreenReport([node("a.mystery", { status: "unknown" })]);
    expect(out).toContain("a.mystery");
    expect(out).toContain("(no sources — unknown)");
  });

  test("summary table counts", () => {
    const nodes = [
      node("a.one", { sources: [src("m.c", 1, 2)] }),
      node("a.two", { sources: [src("m.c", 3, 4)] }),
      node("a.three", { sources: [src("other.c", 1, 2)] }),
    ];
    const out = renderPrescreenReport(nodes);
    expect(out).toContain("| m.c | 2 |");
    expect(out).toContain("| other.c | 1 |");
  });

  test("status filter", () => {
    const out = renderPrescreenReport(
      [node("a.under", { sources: [src("m.c", 1, 2)] }), node("a.conf", { status: "confirmed", sources: [src("m.c", 3, 4)] })],
      { status: "under_review" },
    );
    expect(out).toContain("a.under");
    expect(out).not.toContain("a.conf");
  });
});