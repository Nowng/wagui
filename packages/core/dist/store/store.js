import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, } from "node:fs";
import { dirname, join } from "node:path";
import { parseSpecNode } from "../models/index.js";
import { allSourcesVerified, verifySpecSources } from "../verify/sources.js";
import { appendEvent } from "./events.js";
import { SpecIndex } from "./index-db.js";
import { markdownToSpec, specToMarkdown } from "./markdown.js";
import { canTransition } from "./state-machine.js";
export class SpecStoreError extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.code = code;
        this.name = "SpecStoreError";
    }
}
const TYPE_DIRS = {
    requirement: "requirements",
    constraint: "requirements",
    "design-decision": "design",
    "impl-note": "impl",
    "test-case": "tests",
};
const ALL_STATUS = ["generated", "under_review", "confirmed", "superseded", "deleted", "unknown"];
const ALL_TYPES = ["requirement", "design-decision", "impl-note", "test-case", "constraint"];
const today = () => new Date().toISOString().slice(0, 10);
/**
 * File-backed spec store (spec §6.4). Markdown files are the truth;
 * the SQLite index and the event log are derived and rebuildable.
 * All writes go through this facade so validation and gating cannot be bypassed.
 */
export class SpecStore {
    root;
    sourceRoot;
    specsDir;
    eventLogPath;
    indexPath;
    graphPath;
    index = null;
    entries = new Map();
    loaded = false;
    constructor(root, sourceRoot, specsDir, eventLogPath, indexPath, graphPath) {
        this.root = root;
        this.sourceRoot = sourceRoot;
        this.specsDir = specsDir;
        this.eventLogPath = eventLogPath;
        this.indexPath = indexPath;
        this.graphPath = graphPath;
    }
    static open(root, opts = {}) {
        const specsDir = join(root, "specs");
        for (const dir of ["requirements", "design", "impl", "tests", "_meta"]) {
            mkdirSync(join(specsDir, dir), { recursive: true });
        }
        return new SpecStore(root, opts.sourceRoot ?? root, specsDir, join(specsDir, "_meta", "events.jsonl"), join(specsDir, "_meta", "index.db"), join(specsDir, "_graph", "graph.json"));
    }
    /** Markdown path for a node, derived from its type (spec §6.4). */
    specPath(node) {
        return join(this.specsDir, TYPE_DIRS[node.type], `${node.id}.md`);
    }
    ensureLoaded() {
        if (this.loaded)
            return;
        this.loaded = true;
        for (const dir of Object.values(TYPE_DIRS)) {
            const abs = join(this.specsDir, dir);
            if (!existsSync(abs))
                continue;
            for (const name of readdirSync(abs)) {
                if (!name.endsWith(".md"))
                    continue;
                const path = join(abs, name);
                let file;
                try {
                    file = markdownToSpec(readFileSync(path, "utf-8"));
                }
                catch (error) {
                    throw new SpecStoreError(`invalid spec file: ${path}: ${error.message}`, "invalid");
                }
                this.entries.set(file.node.id, { path, node: file.node, body: file.body });
            }
        }
    }
    persist(file, event) {
        const path = this.specPath(file.node);
        const text = specToMarkdown(file);
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.tmp-${process.pid}`;
        writeFileSync(tmp, text, "utf-8");
        renameSync(tmp, path);
        appendEvent(this.eventLogPath, {
            at: new Date().toISOString(),
            specId: file.node.id,
            action: event.action,
            by: event.by,
            ...(event.note !== undefined ? { note: event.note } : {}),
            ...(event.from !== undefined ? { from: event.from } : {}),
            ...(event.to !== undefined ? { to: event.to } : {}),
        });
        if (this.index)
            this.index.upsert(file.node, path, file.body);
    }
    verificationCtx(node) {
        const checks = verifySpecSources(node.sources, this.sourceRoot);
        return { sourceCount: node.sources.length, allSourcesVerified: allSourcesVerified(checks) };
    }
    /** Create or update a spec node. Idempotent: same id never duplicates. */
    upsert(node, opts = {}) {
        this.ensureLoaded();
        const parsed = (() => {
            try {
                return parseSpecNode(node);
            }
            catch (error) {
                throw new SpecStoreError(`invalid spec node: ${error.message}`, "invalid");
            }
        })();
        for (const edge of parsed.edges) {
            if (edge.to !== parsed.id && !this.entries.has(edge.to)) {
                throw new SpecStoreError(`unknown edge target: ${edge.to}`, "invalid");
            }
        }
        const existing = this.entries.get(parsed.id);
        const created = existing === undefined;
        if (!created && existing.node.status !== parsed.status) {
            const ctx = {
                ...this.verificationCtx(parsed),
                edges: parsed.edges,
                review: [...parsed.review, { at: today(), by: opts.by ?? "agent", action: "transition" }],
            };
            const gate = canTransition(existing.node.status, parsed.status, ctx);
            if (!gate.ok) {
                throw new SpecStoreError(`transition rejected: ${gate.reason} (${existing.node.status} -> ${parsed.status})`, "transition_rejected");
            }
        }
        if (parsed.status === "confirmed") {
            const { sourceCount, allSourcesVerified } = this.verificationCtx(parsed);
            if (sourceCount === 0 || !allSourcesVerified) {
                throw new SpecStoreError(`transition rejected: ${sourceCount === 0 ? "no_sources" : "unverified_sources"}`, "transition_rejected");
            }
        }
        const review = [
            ...(existing?.node.review ?? []),
            ...parsed.review,
            {
                at: today(),
                by: opts.by ?? "agent",
                action: created ? "create" : existing.node.status !== parsed.status ? "transition" : "edit",
                ...(opts.note !== undefined ? { note: opts.note } : {}),
            },
        ];
        const file = { node: { ...parsed, review }, body: opts.body ?? existing?.body ?? "" };
        this.entries.set(parsed.id, { path: this.specPath(file.node), node: file.node, body: file.body });
        this.persist(file, {
            action: created ? "create" : existing.node.status !== parsed.status ? "transition" : "update",
            by: opts.by ?? "agent",
            ...(opts.note !== undefined ? { note: opts.note } : {}),
            ...(created ? {} : { from: existing.node.status, to: parsed.status }),
        });
        return { created };
    }
    /** Explicit lifecycle transition; gated by the state machine and source verification. */
    transition(id, to, opts = {}) {
        this.ensureLoaded();
        const entry = this.entries.get(id);
        if (!entry)
            throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
        const from = entry.node.status;
        const pending = {
            at: today(),
            by: opts.by ?? "agent",
            action: "transition",
            ...(opts.note !== undefined ? { note: opts.note } : {}),
        };
        const gate = canTransition(from, to, {
            ...this.verificationCtx(entry.node),
            edges: entry.node.edges,
            review: [...entry.node.review, pending],
        });
        if (!gate.ok) {
            throw new SpecStoreError(`transition rejected: ${gate.reason} (${from} -> ${to})`, "transition_rejected");
        }
        const node = { ...entry.node, status: to, review: [...entry.node.review, pending] };
        this.entries.set(id, { ...entry, node });
        this.persist({ node, body: entry.body }, { action: "transition", by: opts.by ?? "agent", from, to, ...(opts.note !== undefined ? { note: opts.note } : {}) });
        return node;
    }
    /** Add a typed edge; the target must exist. Duplicate links are ignored. */
    link(id, edge) {
        this.ensureLoaded();
        const entry = this.entries.get(id);
        if (!entry)
            throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
        if (!this.entries.has(edge.to)) {
            throw new SpecStoreError(`unknown edge target: ${edge.to}`, "invalid");
        }
        const edges = entry.node.edges.some((e) => e.type === edge.type && e.to === edge.to)
            ? entry.node.edges
            : [...entry.node.edges, edge];
        const node = { ...entry.node, edges };
        this.entries.set(id, { ...entry, node });
        this.persist({ node, body: entry.body }, { action: "link", by: "agent" });
        return node;
    }
    /** Remove a typed edge (no-op when absent). */
    unlink(id, edge) {
        this.ensureLoaded();
        const entry = this.entries.get(id);
        if (!entry)
            throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
        const edges = entry.node.edges.filter((e) => !(e.type === edge.type && e.to === edge.to));
        const node = { ...entry.node, edges };
        this.entries.set(id, { ...entry, node });
        this.persist({ node, body: entry.body }, { action: "unlink", by: "agent" });
        return node;
    }
    /** Append a free-form review event. */
    note(id, entry) {
        this.ensureLoaded();
        const current = this.entries.get(id);
        if (!current)
            throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
        const review = {
            at: today(),
            by: entry.by ?? "agent",
            action: entry.action ?? "note",
            note: entry.note,
        };
        const node = { ...current.node, review: [...current.node.review, review] };
        this.entries.set(id, { ...current, node });
        this.persist({ node, body: current.body }, { action: "note", by: review.by, note: entry.note });
        return node;
    }
    /** All spec files on disk, sorted by id. */
    list() {
        this.ensureLoaded();
        return [...this.entries.values()]
            .map(({ path, node, body }) => ({ path, node, body }))
            .sort((a, b) => a.node.id.localeCompare(b.node.id))
            .map(({ node, body }) => ({ node, body }));
    }
    get(id) {
        this.ensureLoaded();
        return this.entries.get(id)?.node ?? null;
    }
    /** Query by filter; uses the index when present, else an in-memory scan. */
    query(filter = {}) {
        this.ensureLoaded();
        let ids;
        if (this.index && existsSync(this.indexPath)) {
            ids = this.index.idsByFilter(filter);
        }
        else {
            ids = [...this.entries.values()]
                .filter(({ node }) => {
                if (filter.status && !filter.status.includes(node.status))
                    return false;
                if (filter.type && !filter.type.includes(node.type))
                    return false;
                if (filter.nature && !filter.nature.includes(node.nature))
                    return false;
                if (filter.missingEvidence && node.sources.length !== 0)
                    return false;
                return true;
            })
                .map(({ node }) => node.id);
        }
        return ids
            .map((id) => this.entries.get(id)?.node)
            .filter((n) => n !== undefined)
            .sort((a, b) => a.id.localeCompare(b.id));
    }
    /** Full-text-ish search: index when present, else substring over id/title/body. */
    search(text, limit = 50) {
        this.ensureLoaded();
        const needle = text.toLowerCase();
        let ids;
        if (this.index && existsSync(this.indexPath)) {
            ids = this.index.searchIds(text, limit);
        }
        else {
            ids = [...this.entries.values()]
                .filter(({ node, body }) => `${node.id}\n${node.title}\n${body}`.toLowerCase().includes(needle))
                .map(({ node }) => node.id);
        }
        return ids
            .map((id) => this.entries.get(id)?.node)
            .filter((n) => n !== undefined)
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, limit);
    }
    /** Counts per status/type. `unknown` items are always reported, never filtered. */
    counts() {
        this.ensureLoaded();
        const byStatus = Object.fromEntries(ALL_STATUS.map((s) => [s, 0]));
        const byType = Object.fromEntries(ALL_TYPES.map((t) => [t, 0]));
        for (const { node } of this.entries.values()) {
            byStatus[node.status] += 1;
            byType[node.type] += 1;
        }
        return { total: this.entries.size, byStatus, byType, unknownCount: byStatus.unknown };
    }
    /** Rebuild the derived index and graph export from the files. */
    rebuildIndex() {
        this.ensureLoaded();
        this.index?.close();
        this.index = SpecIndex.open(this.indexPath);
        this.index.rebuild([...this.entries.values()].map(({ path, node, body }) => ({ path, file: { node, body } })));
        mkdirSync(dirname(this.graphPath), { recursive: true });
        writeFileSync(this.graphPath, JSON.stringify({
            generatedAt: new Date().toISOString(),
            nodes: [...this.entries.values()].map(({ node }) => ({
                id: node.id,
                type: node.type,
                status: node.status,
                edges: node.edges,
            })),
        }, null, 2), "utf-8");
    }
    close() {
        this.index?.close();
        this.index = null;
    }
}
