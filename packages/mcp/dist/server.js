import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { SpecStore, SpecStoreError, checkDrift, computeCoverage, exportDossier, loadFacts, parseSpecNode, sampleForReview, scanRepo, scanWithExtractor, verifyStoreSpecs, } from "@wagui/core";
// Module-level store cache keyed by root; `current` is the store used by tools 2-8.
const stores = new Map();
let current = null;
function resolveStore() {
    if (!current)
        throw new Error("call wg_store_open first");
    return current;
}
function openStore(root) {
    let store = stores.get(root);
    if (!store) {
        store = SpecStore.open(root);
        stores.set(root, store);
    }
    return store;
}
function text(value) {
    return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}
function fail(error) {
    return {
        content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
        isError: true,
    };
}
/**
 * Build the wagui MCP server with the 16 wg_ tools.
 * Thin handlers only: every validation and business rule lives in @wagui/core.
 */
export function createWaguiServer() {
    const server = new McpServer({ name: "wagui", version: "0.1.0" });
    server.registerTool("wg_store_open", {
        description: "Open (or reuse) a SpecStore at root and make it current for the spec tools.",
        inputSchema: { root: z.string().min(1), sourceRoot: z.string().optional() },
    }, (args) => {
        try {
            const store = SpecStore.open(args.root, args.sourceRoot ? { sourceRoot: args.sourceRoot } : {});
            stores.set(args.root, store);
            current = store;
            return text({ ok: true, specCount: store.list().length });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_get", {
        description: "Get one spec node by id from the current store.",
        inputSchema: { id: z.string().min(1) },
    }, (args) => {
        try {
            const node = resolveStore().get(args.id);
            if (!node)
                throw new SpecStoreError(`spec not found: ${args.id}`, "not_found");
            return text(node);
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_query", {
        description: "Query spec nodes by status/type/nature or missing evidence.",
        inputSchema: {
            status: z.array(z.string()).optional(),
            type: z.array(z.string()).optional(),
            nature: z.array(z.string()).optional(),
            missingEvidence: z.boolean().optional(),
        },
    }, (args) => {
        try {
            return text(resolveStore().query({
                ...(args.status ? { status: args.status } : {}),
                ...(args.type ? { type: args.type } : {}),
                ...(args.nature ? { nature: args.nature } : {}),
                ...(args.missingEvidence !== undefined ? { missingEvidence: args.missingEvidence } : {}),
            }));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_search", {
        description: "Full-text (or substring fallback) search over spec nodes.",
        inputSchema: { query: z.string().min(1), limit: z.number().int().positive().optional() },
    }, (args) => {
        try {
            return text(resolveStore().search(args.query, args.limit ?? 50));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_upsert", {
        description: "Create or update a spec node. Idempotent per id; lifecycle gates enforced in core.",
        inputSchema: {
            node: z.unknown(),
            body: z.string().optional(),
            by: z.string().optional(),
            note: z.string().optional(),
        },
    }, (args) => {
        try {
            const node = parseSpecNode(args.node);
            return text(resolveStore().upsert(node, {
                ...(args.body !== undefined ? { body: args.body } : {}),
                ...(args.by !== undefined ? { by: args.by } : {}),
                ...(args.note !== undefined ? { note: args.note } : {}),
            }));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_transition", {
        description: "Transition a spec node through the lifecycle state machine.",
        inputSchema: { id: z.string().min(1), to: z.string().min(1), by: z.string().optional(), note: z.string().optional() },
    }, (args) => {
        try {
            resolveStore().transition(args.id, args.to, {
                ...(args.by !== undefined ? { by: args.by } : {}),
                ...(args.note !== undefined ? { note: args.note } : {}),
            });
            return text({ ok: true });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_link", {
        description: "Add (or remove) a typed edge from a spec node to another existing node.",
        inputSchema: {
            id: z.string().min(1),
            edge: z.object({ type: z.string().min(1), to: z.string().min(1) }),
            remove: z.boolean().optional(),
        },
    }, (args) => {
        try {
            const store = resolveStore();
            const edge = { type: args.edge.type, to: args.edge.to };
            if (args.remove)
                store.unlink(args.id, edge);
            else
                store.link(args.id, edge);
            return text({ ok: true });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_spec_note", {
        description: "Append a review note to a spec node.",
        inputSchema: { id: z.string().min(1), by: z.string().optional(), note: z.string().min(1) },
    }, (args) => {
        try {
            resolveStore().note(args.id, {
                ...(args.by !== undefined ? { by: args.by } : {}),
                note: args.note,
            });
            return text({ ok: true });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_scan", {
        description: "Scan a repository for facts and write facts/facts.json. Default path is tree-sitter (C-family); pass an extractor manifest to use an external fact extractor instead.",
        inputSchema: {
            root: z.string().min(1),
            incremental: z.boolean().optional(),
            outPath: z.string().min(1).optional(),
            extractor: z
                .object({
                name: z.string().min(1),
                languages: z.array(z.string().min(1)).min(1),
                command: z.string().min(1),
                args: z.array(z.string()).default([]),
            })
                .optional(),
        },
    }, (args) => {
        try {
            if (args.extractor) {
                return text(scanWithExtractor(args.root, { ...args.extractor, description: "" }, { ...(args.outPath ? { outPath: args.outPath } : {}) }));
            }
            return text(scanRepo({
                repoRoot: args.root,
                ...(args.incremental !== undefined ? { incremental: args.incremental } : {}),
                ...(args.outPath ? { outPath: args.outPath } : {}),
            }));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_coverage", {
        description: "Report spec coverage over function/macro facts: which facts no spec cites yet.",
        inputSchema: {
            root: z.string().min(1),
            module: z.string().optional(),
            kind: z.enum(["function", "macro", "class"]).optional(),
            factsPath: z.string().optional(),
        },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const factsPath = args.factsPath ?? join(store.root, "facts", "facts.json");
            if (!existsSync(factsPath)) {
                scanRepo({ repoRoot: store.sourceRoot, outPath: factsPath, incremental: true });
            }
            const facts = loadFacts(factsPath).facts;
            const nodes = store.list().map((file) => file.node);
            return text(computeCoverage(facts, nodes, {
                ...(args.module !== undefined ? { module: args.module } : {}),
                ...(args.kind !== undefined ? { kind: args.kind } : {}),
            }));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_check_drift", {
        description: "Compare spec source digests against current code; reports changed/moved/missing drift and unverifiable (empty-digest) sources.",
        inputSchema: {
            root: z.string().min(1),
            factsPath: z.string().optional(),
        },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const factsPath = args.factsPath ?? join(store.root, "facts", "facts.json");
            if (!existsSync(factsPath)) {
                scanRepo({ repoRoot: store.sourceRoot, outPath: factsPath, incremental: true });
            }
            const facts = loadFacts(factsPath).facts;
            const nodes = store.list().map((file) => file.node);
            return text(checkDrift(nodes, facts, store.sourceRoot));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_reverse_report", {
        description: "Report spec counts, unknown ids, and citation pass rate for a store root.",
        inputSchema: { root: z.string().min(1) },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const nodes = store.list().map((file) => file.node);
            return text({
                counts: store.counts(),
                unknownIds: nodes.filter((n) => n.status === "unknown").map((n) => n.id),
                passRate: verifyStoreSpecs(nodes, store.sourceRoot).passRate,
            });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_verify_citations", {
        description: "Verify spec nodes' sources against their files; returns verdicts and pass rate. " +
            "Full mode (no sample/ids) verifies every node and returns {verdicts, passRate}. " +
            "Pass `ids` to verify specific nodes, or `sample` for a deterministic fidelity sample " +
            "(stratified by source file, seeded per root+UTC day); those modes return {ids, seed?, verdicts, passRate}.",
        inputSchema: {
            root: z.string().min(1),
            sample: z.number().int().positive().optional(),
            ids: z.array(z.string()).optional(),
        },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const allNodes = store.list().map((file) => file.node);
            if (args.ids) {
                // Explicit ids: resolve each via the store; unknown ids fail loudly.
                const nodes = args.ids.map((id) => {
                    const node = store.get(id);
                    if (!node)
                        throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
                    return node;
                });
                const report = verifyStoreSpecs(nodes, store.sourceRoot);
                return text({ ids: args.ids, verdicts: report.verdicts, passRate: report.passRate });
            }
            if (args.sample) {
                const sample = sampleForReview(allNodes, {
                    sample: args.sample,
                    seed: `${args.root}:${new Date().toISOString().slice(0, 10)}`,
                });
                const idSet = new Set(sample.ids);
                const nodes = allNodes.filter((node) => idSet.has(node.id));
                const report = verifyStoreSpecs(nodes, store.sourceRoot);
                return text({ ids: sample.ids, seed: sample.seed, verdicts: report.verdicts, passRate: report.passRate });
            }
            // Full mode: response shape unchanged for backward compatibility.
            return text(verifyStoreSpecs(allNodes, store.sourceRoot));
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_export_dossier", {
        description: "Render a spec store into a portable dossier: markdown modules (dossier/) and a self-contained HTML report (index.html). Requires specs/ under storeRoot and an explicit outDir; missing store or outDir is a tool error, never a silent empty dossier.",
        inputSchema: {
            storeRoot: z.string().min(1),
            outDir: z.string().min(1).optional(),
            format: z.enum(["md", "html", "both"]).optional(),
            generatedAt: z.string().optional(),
        },
    }, (args) => {
        try {
            const { data, outputs } = exportDossier(args.storeRoot, {
                ...(args.outDir !== undefined ? { outDir: args.outDir } : {}),
                ...(args.format !== undefined ? { format: args.format } : {}),
                ...(args.generatedAt !== undefined ? { generatedAt: args.generatedAt } : {}),
            });
            return text({
                items: data.counts.total,
                byStatus: data.counts.byStatus,
                outputs,
            });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_review_queue", {
        description: "List specs in the review queue, filtered by status. Returns spec IDs with basic metadata. " +
            "Optional sampling for fidelity spot-checks.",
        inputSchema: {
            root: z.string().min(1),
            status: z.array(z.string()).optional(),
            limit: z.number().int().positive().optional(),
            sample: z.number().int().positive().optional(),
        },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const allNodes = store.list().map((file) => file.node);
            // Filter by status (default: under_review)
            const statuses = args.status ?? ["under_review"];
            let filtered = allNodes.filter((node) => statuses.includes(node.status));
            // Apply sampling if requested
            if (args.sample && args.sample < filtered.length) {
                const sample = sampleForReview(filtered, {
                    sample: args.sample,
                    seed: `${args.root}:${new Date().toISOString().slice(0, 10)}`,
                });
                const idSet = new Set(sample.ids);
                filtered = filtered.filter((node) => idSet.has(node.id));
            }
            // Apply limit
            if (args.limit && args.limit < filtered.length) {
                filtered = filtered.slice(0, args.limit);
            }
            return text({
                count: filtered.length,
                specs: filtered.map((node) => ({
                    id: node.id,
                    title: node.title,
                    status: node.status,
                    confidence: node.confidence,
                })),
            });
        }
        catch (error) {
            return fail(error);
        }
    });
    server.registerTool("wg_review_submit", {
        description: "Submit a review decision for a spec. 'confirm' transitions the spec to " +
            "'confirmed' (gated: all cited sources must exist on disk with a matching " +
            "digest). 'reject' transitions the spec to 'unknown' (the rework pool) and " +
            "requires a note with the reason. The decision is recorded as a review " +
            "event in the audit log.",
        inputSchema: {
            root: z.string().min(1),
            specId: z.string().min(1),
            decision: z.enum(["confirm", "reject"]),
            reviewer: z.string().min(1).default("agent"),
            note: z.string().optional(),
        },
    }, (args) => {
        try {
            const store = openStore(args.root);
            const node = store.get(args.specId);
            if (!node)
                throw new SpecStoreError(`spec not found: ${args.specId}`, "not_found");
            if (args.decision === "reject" && !args.note) {
                throw new SpecStoreError("reject requires a note with the reason", "invalid");
            }
            // confirm -> confirmed (store.transition enforces the verified-source gate);
            // reject -> unknown (rework pool), never a silent delete.
            const newStatus = args.decision === "confirm" ? "confirmed" : "unknown";
            store.transition(args.specId, newStatus, {
                by: args.reviewer,
                note: args.note ?? `review ${args.decision}`,
            });
            return text({
                ok: true,
                specId: args.specId,
                decision: args.decision,
                newStatus,
            });
        }
        catch (error) {
            return fail(error);
        }
    });
    return server;
}
