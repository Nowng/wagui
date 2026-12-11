import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeDigest, loadFacts, specToMarkdown, type SpecNode } from "@wagui/core";
import { createWaguiServer } from "../server.js";

const repoRoot = mkdtempSync(join(tmpdir(), "wagui-mcp-src-"));
const storeRoot = mkdtempSync(join(tmpdir(), "wagui-mcp-store-"));
writeFileSync(join(storeRoot, "target.c"), "int store_target(void) { return 1; }\nint store_other(void);\n");

const NODE: SpecNode = {
  id: "req.demo",
  type: "requirement",
  ears: "event",
  status: "generated",
  nature: "technical",
  origin: "explicit",
  confidence: 0.9,
  title: "Demo requirement",
  sources: [],
  edges: [],
  review: [],
};

const goodSource = () => ({
  path: "target.c",
  startLine: 1,
  endLine: 2,
  digest: computeDigest(join(storeRoot, "target.c"), 1, 2),
  certainty: "static" as const,
});

let client: Client;

beforeAll(async () => {
  const server = createWaguiServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
});

afterAll(() => {
  void client.close();
});

const call = async (name: string, args: Record<string, unknown> = {}) =>
  (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
  };

const callJson = async (name: string, args: Record<string, unknown> = {}) => {
  const res = await call(name, args);
  expect(res.isError).toBeUndefined();
  return JSON.parse(res.content[0].text as string);
};

describe("wagui MCP server", () => {
  it("lists exactly the 16 wg_ tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "wg_check_drift",
        "wg_coverage",
        "wg_export_dossier",
        "wg_reverse_report",
        "wg_review_queue",
        "wg_review_submit",
        "wg_scan",
        "wg_spec_get",
        "wg_spec_link",
        "wg_spec_note",
        "wg_spec_query",
        "wg_spec_search",
        "wg_spec_transition",
        "wg_spec_upsert",
        "wg_store_open",
        "wg_verify_citations",
      ].sort(),
    );
  });

  it("wg_export_dossier renders a dossier from a store root", async () => {
    const exportStore = mkdtempSync(join(tmpdir(), "wagui-mcp-export-"));
    mkdirSync(join(exportStore, "specs", "requirements"), { recursive: true });
    const exportNode: SpecNode = {
      ...NODE,
      id: "req.export-demo",
      sources: [{ path: "target.c", startLine: 1, endLine: 2, digest: "sha256:exportdemo", certainty: "static" }],
    };
    writeFileSync(
      join(exportStore, "specs", "requirements", "req.export-demo.md"),
      specToMarkdown({ node: exportNode, body: "Export fixture body." }),
    );
    const outDir = mkdtempSync(join(tmpdir(), "wagui-mcp-export-out-"));
    const res = await callJson("wg_export_dossier", {
      storeRoot: exportStore,
      outDir,
      format: "both",
      generatedAt: "2026-12-07T00:00:00Z",
    });
    expect(res.items).toBe(1);
    expect(res.outputs.some((p: string) => p.endsWith("index.html"))).toBe(true);
    expect(res.outputs.some((p: string) => p.endsWith(join("dossier", "index.md")))).toBe(true);
    expect(existsSync(join(outDir, "index.html"))).toBe(true);
    expect(existsSync(join(outDir, "dossier", "index.md"))).toBe(true);
    const bogus = await call("wg_export_dossier", {
      storeRoot: join(tmpdir(), "definitely-not-a-wagui-store"),
      outDir,
    });
    expect(bogus.isError).toBe(true);
  });

  it("end-to-end: open, upsert, query, transition, verify, report", async () => {
    await call("wg_store_open", { root: storeRoot });
    await call("wg_spec_upsert", {
      node: { ...NODE, status: "under_review", sources: [goodSource()] },
      by: "agent",
    });
    expect((await callJson("wg_spec_get", { id: "req.demo" })).status).toBe("under_review");
    expect((await callJson("wg_spec_query", { status: ["under_review"] })).map((n: SpecNode) => n.id)).toEqual([
      "req.demo",
    ]);
    expect((await callJson("wg_spec_search", { query: "demo" })).map((n: SpecNode) => n.id)).toEqual(["req.demo"]);
    await call("wg_spec_transition", { id: "req.demo", to: "confirmed", by: "human" });
    const report = await callJson("wg_reverse_report", { root: storeRoot });
    expect(report.counts.total).toBe(1);
    expect(report.passRate.rate).toBe(1);
    const verify = await callJson("wg_verify_citations", { root: storeRoot });
    expect(verify.verdicts[0].status).toBe("verified");
  });

  it("returns tool errors instead of crashing", async () => {
    const res = await call("wg_spec_get", { id: "req.ghost" });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not found|not_found/i);
  });

  describe("wg_coverage", () => {
    const makeFacts = () => ({
      generatedAt: "2026-12-06T00:00:00.000Z",
      fileCount: 1,
      facts: [
        { id: "fact:parse:1", kind: "function", name: "cjson_parse", file: "cov.c", startLine: 1, endLine: 3, digest: "sha256:aa" },
        { id: "fact:alloc:5", kind: "function", name: "cjson_alloc", file: "cov.c", startLine: 5, endLine: 7, digest: "sha256:bb" },
      ],
    });

    const writeFacts = (root: string) => {
      writeFileSync(join(root, "cov.c"), "int cjson_parse(void) { return 0; }\n\nint cjson_alloc(void) { return 1; }\n");
      const factsDir = join(root, "facts");
      mkdirSync(factsDir);
      const factsPath = join(factsDir, "facts.json");
      writeFileSync(factsPath, JSON.stringify(makeFacts(), null, 2));
      return factsPath;
    };

    it("reports gaps and coverage from a provided facts file", async () => {
      const root = mkdtempSync(join(tmpdir(), "wagui-cov-"));
      const factsPath = writeFacts(root);
      await call("wg_store_open", { root });
      await call("wg_spec_upsert", {
        node: {
          ...NODE,
          id: "impl.cov.parse",
          status: "under_review",
          sources: [{ path: "cov.c", startLine: 1, endLine: 3, digest: "sha256:aa", certainty: "static" }],
        },
        by: "agent",
      });
      const cov = await callJson("wg_coverage", { root, factsPath });
      expect(cov.denominator).toBe(2);
      expect(cov.covered).toBe(1);
      expect(cov.gaps).toHaveLength(1);
      expect(cov.gaps[0].name).toBe("cjson_alloc");
    });

    it("works with zero specs", async () => {
      const root = mkdtempSync(join(tmpdir(), "wagui-cov0-"));
      const factsPath = writeFacts(root);
      await call("wg_store_open", { root });
      const cov = await callJson("wg_coverage", { root, factsPath });
      expect(cov.denominator).toBe(2);
      expect(cov.covered).toBe(0);
      expect(cov.gaps).toHaveLength(2);
    });

    it("on a missing store fails loudly", async () => {
      const res = await call("wg_coverage", { root: "/nonexistent/nowhere-42" });
      expect(res.isError).toBe(true);
    });
  });

  describe("wg_check_drift", () => {
    const SRC = "int add(int a, int b) { return a + b; }\n";

    const setupDriftRepo = () => {
      const root = mkdtempSync(join(tmpdir(), "wagui-drift-"));
      writeFileSync(join(root, "a.c"), SRC);
      const digest = computeDigest(join(root, "a.c"), 1, 1);
      const factsPath = join(root, "facts.json");
      writeFileSync(
        factsPath,
        JSON.stringify({
          generatedAt: "2026-12-06T00:00:00.000Z",
          fileCount: 1,
          facts: [
            { id: "fact:add:1", kind: "function", name: "add", file: "a.c", startLine: 1, endLine: 1, digest },
          ],
        }),
      );
      return { root, factsPath, digest };
    };

    const driftNode = (digest: string) => ({
      ...NODE,
      id: "impl.add",
      status: "under_review",
      sources: [{ path: "a.c", startLine: 1, endLine: 1, digest, certainty: "static" as const }],
    });

    it("reports clean when digests match", async () => {
      const { root, factsPath, digest } = setupDriftRepo();
      await call("wg_store_open", { root });
      await call("wg_spec_upsert", { node: driftNode(digest), by: "agent" });
      const res = await callJson("wg_check_drift", { root, factsPath });
      expect(res).toEqual({ clean: 1, unverifiableIds: [], drift: [] });
    });

    it("flags changed source when the cited range no longer matches", async () => {
      const { root, factsPath, digest } = setupDriftRepo();
      await call("wg_store_open", { root });
      await call("wg_spec_upsert", { node: driftNode(digest), by: "agent" });
      // Mutate the source inside the cited range, then recompute facts (plan Task 5 step 3.2).
      const mutated = "int add(int a, int b) { return a - b; }\n";
      writeFileSync(join(root, "a.c"), mutated);
      const newDigest = computeDigest(join(root, "a.c"), 1, 1);
      writeFileSync(
        factsPath,
        JSON.stringify({
          generatedAt: "2026-12-06T00:00:00.000Z",
          fileCount: 1,
          facts: [
            { id: "fact:add:1", kind: "function", name: "add", file: "a.c", startLine: 1, endLine: 1, digest: newDigest },
          ],
        }),
      );
      const res = await callJson("wg_check_drift", { root, factsPath });
      expect(res.drift).toHaveLength(1);
      expect(res.drift[0]).toMatchObject({ specId: "impl.add", kind: "changed" });
    });

    it("rejects empty-digest sources at upsert so they never reach the store", async () => {
      // Ruling: SourceSchema requires digest min(1) and markdownToSpec revalidates on
      // load, so an empty-digest node can never exist in a store; the unverifiable
      // path is covered by core unit tests (Task 2). The MCP layer must fail loudly.
      const { root } = setupDriftRepo();
      await call("wg_store_open", { root });
      const up = await call("wg_spec_upsert", { node: driftNode(""), by: "agent" });
      expect(up.isError).toBe(true);
      expect(up.content[0].text).toMatch(/digest/);
      const res = await callJson("wg_check_drift", { root, factsPath: join(root, "facts.json") });
      expect(res).toEqual({ clean: 0, unverifiableIds: [], drift: [] });
    });

    it("on a missing store fails loudly", async () => {
      const res = await call("wg_check_drift", { root: "/nonexistent/nowhere-43" });
      expect(res.isError).toBe(true);
    });
  });
});

describe("wg_verify_citations sampling", () => {
  const sampRoot = mkdtempSync(join(tmpdir(), "wagui-mcp-samp-"));
  writeFileSync(
    join(sampRoot, "s.c"),
    "int s0(void);\nint s1(void);\nint s2(void);\nint s3(void);\nint s4(void);\n",
  );
  const sampNode = (id: string, line: number): SpecNode => ({
    ...NODE,
    id,
    status: "under_review",
    sources: [
      {
        path: "s.c",
        startLine: line,
        endLine: line,
        digest: computeDigest(join(sampRoot, "s.c"), line, line),
        certainty: "static",
      },
    ],
  });

  beforeAll(async () => {
    await call("wg_store_open", { root: sampRoot });
    for (let i = 0; i < 5; i++) {
      await call("wg_spec_upsert", { node: sampNode(`samp.n${i}`, i + 1), by: "agent" });
    }
  });

  it("samples deterministically within a session", async () => {
    const storeIds = ["samp.n0", "samp.n1", "samp.n2", "samp.n3", "samp.n4"];
    const r1 = await callJson("wg_verify_citations", { root: sampRoot, sample: 3 });
    expect(r1.ids).toHaveLength(3);
    for (const id of r1.ids) expect(storeIds).toContain(id);
    expect(r1.verdicts.map((v: { specId: string }) => v.specId).sort()).toEqual([...r1.ids].sort());
    const r2 = await callJson("wg_verify_citations", { root: sampRoot, sample: 3 });
    expect(r2.ids).toEqual(r1.ids);
  });

  it("accepts explicit ids", async () => {
    const r = await callJson("wg_verify_citations", { root: sampRoot, ids: ["samp.n2"] });
    expect(r.verdicts).toHaveLength(1);
    expect(r.verdicts[0].specId).toBe("samp.n2");
  });

  it("fails loudly on unknown id", async () => {
    const res = await call("wg_verify_citations", { root: sampRoot, ids: ["ghost"] });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/ghost/);
  });
});

describe("wg_scan with external extractor", () => {
  const EXTRACT_PY = join(process.cwd(), "..", "..", "extractors", "python", "extract.py");
  const pyRepo = mkdtempSync(join(tmpdir(), "wagui-mcp-py-"));
  writeFileSync(
    join(pyRepo, "sample.py"),
    "def hello():\n    return 1\n\nclass Thing:\n    pass\n",
  );

  it("runs an external extractor and writes a FactsFile", async () => {
    const outPath = join(pyRepo, "out", "facts.json");
    const res = await callJson("wg_scan", {
      root: pyRepo,
      outPath,
      extractor: { name: "py", languages: ["python"], command: "python3", args: [EXTRACT_PY] },
    });
    expect(res.fileCount).toBe(1);
    expect(res.factCount).toBe(2);
    const facts = loadFacts(outPath).facts;
    expect(facts.length).toBeGreaterThan(0);
    expect(facts.every((f) => f.kind === "function" || f.kind === "class")).toBe(true);
    expect(facts.map((f) => f.name).sort()).toEqual(["Thing", "hello"]);
  });

  it("without extractor keeps the tree-sitter path", async () => {
    const root = mkdtempSync(join(tmpdir(), "wagui-mcp-tree-"));
    writeFileSync(join(root, "a.c"), "int greet(void) { return 0; }\n");
    const outPath = join(root, "out", "facts.json");
    const res = await callJson("wg_scan", { root, outPath });
    expect(res.fileCount).toBe(1);
    const facts = loadFacts(outPath).facts;
    expect(facts.some((f) => f.kind === "function" && f.name === "greet")).toBe(true);
  });
});

describe("wg_review_queue and wg_review_submit", () => {
  const reviewRoot = mkdtempSync(join(tmpdir(), "wagui-mcp-review-"));
  writeFileSync(join(reviewRoot, "sample.c"), "int sample_func(void) { return 1; }\n");
  const reviewSource = () => ({
    path: "sample.c",
    startLine: 1,
    endLine: 1,
    digest: computeDigest(join(reviewRoot, "sample.c"), 1, 1),
    certainty: "static" as const,
  });

  beforeAll(async () => {
    await call("wg_store_open", { root: reviewRoot });
    
    // Create test specs with different statuses
    await call("wg_spec_upsert", {
      node: {
        id: "review.test1",
        type: "requirement",
        ears: "event",
        status: "under_review",
        nature: "technical",
        origin: "explicit",
        confidence: 0.8,
        title: "Test requirement 1",
        sources: [reviewSource()],
        edges: [],
        review: [],
      },
      by: "test-agent",
    });
    
    await call("wg_spec_upsert", {
      node: {
        id: "review.test2",
        type: "requirement",
        ears: "event",
        status: "under_review",
        nature: "technical",
        origin: "explicit",
        confidence: 0.9,
        title: "Test requirement 2",
        sources: [reviewSource()],
        edges: [],
        review: [],
      },
      by: "test-agent",
    });
    
    await call("wg_spec_upsert", {
      node: {
        id: "review.test3",
        type: "requirement",
        ears: "event",
        status: "confirmed",
        nature: "technical",
        origin: "explicit",
        confidence: 0.95,
        title: "Test requirement 3",
        sources: [reviewSource()],
        edges: [],
        review: [],
      },
      by: "test-agent",
    });
  });

  it("wg_review_queue lists under_review specs by default", async () => {
    const res = await callJson("wg_review_queue", { root: reviewRoot });
    expect(res.count).toBe(2);
    expect(res.specs).toHaveLength(2);
    expect(res.specs.every((s: { status: string }) => s.status === "under_review")).toBe(true);
  });

  it("wg_review_queue filters by status", async () => {
    const res = await callJson("wg_review_queue", { root: reviewRoot, status: ["confirmed"] });
    expect(res.count).toBe(1);
    expect(res.specs[0].id).toBe("review.test3");
  });

  it("wg_review_queue respects limit", async () => {
    const res = await callJson("wg_review_queue", { root: reviewRoot, limit: 1 });
    expect(res.count).toBe(1);
  });

  it("wg_review_submit confirms a spec", async () => {
    const res = await callJson("wg_review_submit", {
      root: reviewRoot,
      specId: "review.test1",
      decision: "confirm",
      reviewer: "test-agent",
      note: "Looks good",
    });
    expect(res.ok).toBe(true);
    expect(res.newStatus).toBe("confirmed");

    // Verify status changed and the decision was recorded in the audit log
    const node = await callJson("wg_spec_get", { id: "review.test1" });
    expect(node.status).toBe("confirmed");
    expect(node.review).toHaveLength(2);
    expect(node.review[1].action).toBe("transition");
    expect(node.review[1].by).toBe("test-agent");
    expect(node.review[1].note).toBe("Looks good");
  });

  it("wg_review_submit rejects a spec into the rework pool", async () => {
    const res = await callJson("wg_review_submit", {
      root: reviewRoot,
      specId: "review.test2",
      decision: "reject",
      reviewer: "test-agent",
      note: "Citation points at the wrong function",
    });
    expect(res.ok).toBe(true);
    expect(res.newStatus).toBe("unknown");

    // Verify status changed and the decision was recorded in the audit log
    const node = await callJson("wg_spec_get", { id: "review.test2" });
    expect(node.status).toBe("unknown");
    expect(node.review).toHaveLength(2);
    expect(node.review[1].action).toBe("transition");
    expect(node.review[1].by).toBe("test-agent");
  });

  it("wg_review_submit requires a note when rejecting", async () => {
    const res = await call("wg_review_submit", {
      root: reviewRoot,
      specId: "review.test2",
      decision: "reject",
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("requires a note");
  });

  it("wg_review_submit fails on unknown spec", async () => {
    const res = await call("wg_review_submit", {
      root: reviewRoot,
      specId: "nonexistent",
      decision: "confirm",
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not found/);
  });
});
