import { describe, expect, it } from "vitest";
import { markdownToSpec, specToMarkdown } from "../markdown.js";
import type { SpecFile } from "../markdown.js";
import type { SpecNode } from "../../models/index.js";

const NODE: SpecNode = {
  id: "req.demo.session-timeout",
  type: "requirement",
  ears: "event",
  status: "under_review",
  nature: "business",
  origin: "inferred",
  confidence: 0.8,
  title: "Session timeout is 30 minutes",
  sources: [{ path: "src/auth.ts", startLine: 10, endLine: 20, digest: "sha256:abc", certainty: "static" }],
  edges: [{ type: "satisfies", to: "req.demo" }],
  review: [{ at: "2026-12-06", by: "agent", action: "create" }],
};

describe("markdown serialization", () => {
  it("round-trips node and body", () => {
    const file: SpecFile = { node: NODE, body: "The session timeout **is 30 minutes**.\n\nSee auth module." };
    const text = specToMarkdown(file);
    expect(text.startsWith("---\n")).toBe(true);
    const back = markdownToSpec(text);
    expect(back.node).toEqual(NODE);
    expect(back.body).toBe(file.body);
  });

  it("preserves unicode and empty body", () => {
    const file: SpecFile = { node: NODE, body: "" };
    expect(markdownToSpec(specToMarkdown(file)).node).toEqual(NODE);
  });

  it("rejects text without frontmatter", () => {
    expect(() => markdownToSpec("just some markdown")).toThrow(/frontmatter|spec/i);
  });

  it("rejects invalid yaml payload", () => {
    const bad = { ...NODE, status: "shipped" } as unknown as SpecNode;
    expect(() => markdownToSpec(specToMarkdown({ node: bad, body: "" }))).toThrow();
  });
});