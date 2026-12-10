import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type {
  Edge,
  Nature,
  Origin,
  ReviewEvent,
  SpecNode,
  SpecType,
  Status,
} from "../models/index.js";
import { parseSpecNode } from "../models/index.js";
import { allSourcesVerified, verifySpecSources } from "../verify/sources.js";
import { appendEvent } from "./events.js";
import { SpecIndex } from "./index-db.js";
import { markdownToSpec, specToMarkdown, type SpecFile } from "./markdown.js";
import { canTransition } from "./state-machine.js";

export type SpecStoreErrorCode = "not_found" | "invalid" | "transition_rejected";

export class SpecStoreError extends Error {
  constructor(
    message: string,
    public readonly code: SpecStoreErrorCode,
  ) {
    super(message);
    this.name = "SpecStoreError";
  }
}

export type SpecQueryFilter = {
  status?: Status[];
  type?: SpecType[];
  nature?: Nature[];
  missingEvidence?: boolean;
};

export type UpsertOptions = { body?: string; by?: string; note?: string };

const TYPE_DIRS: Record<SpecType, string> = {
  requirement: "requirements",
  constraint: "requirements",
  "design-decision": "design",
  "impl-note": "impl",
  "test-case": "tests",
};

const ALL_STATUS: Status[] = ["generated", "under_review", "confirmed", "superseded", "deleted", "unknown"];
const ALL_TYPES: SpecType[] = ["requirement", "design-decision", "impl-note", "test-case", "constraint"];

const today = (): string => new Date().toISOString().slice(0, 10);

type Entry = { path: string; node: SpecNode; body: string };

/**
 * File-backed spec store (spec §6.4). Markdown files are the truth;
 * the SQLite index and the event log are derived and rebuildable.
 * All writes go through this facade so validation and gating cannot be bypassed.
 */
export class SpecStore {
  private index: SpecIndex | null = null;
  private entries = new Map<string, Entry>();
  private loaded = false;

  private constructor(
    public readonly root: string,
    public readonly sourceRoot: string,
    private readonly specsDir: string,
    private readonly eventLogPath: string,
    private readonly indexPath: string,
    private readonly graphPath: string,
  ) {}

  static open(root: string, opts: { sourceRoot?: string } = {}): SpecStore {
    const specsDir = join(root, "specs");
    for (const dir of ["requirements", "design", "impl", "tests", "_meta"]) {
      mkdirSync(join(specsDir, dir), { recursive: true });
    }
    return new SpecStore(
      root,
      opts.sourceRoot ?? root,
      specsDir,
      join(specsDir, "_meta", "events.jsonl"),
      join(specsDir, "_meta", "index.db"),
      join(specsDir, "_graph", "graph.json"),
    );
  }

  /** Markdown path for a node, derived from its type (spec §6.4). */
  specPath(node: Pick<SpecNode, "id" | "type">): string {
    return join(this.specsDir, TYPE_DIRS[node.type], `${node.id}.md`);
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    for (const dir of Object.values(TYPE_DIRS)) {
      const abs = join(this.specsDir, dir);
      if (!existsSync(abs)) continue;
      for (const name of readdirSync(abs)) {
        if (!name.endsWith(".md")) continue;
        const path = join(abs, name);
        let file: SpecFile;
        try {
          file = markdownToSpec(readFileSync(path, "utf-8"));
        } catch (error) {
          throw new SpecStoreError(`invalid spec file: ${path}: ${(error as Error).message}`, "invalid");
        }
        this.entries.set(file.node.id, { path, node: file.node, body: file.body });
      }
    }
  }

  private persist(file: SpecFile, event: { action: string; by: string; note?: string; from?: Status; to?: Status }): void {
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
    if (this.index) this.index.upsert(file.node, path, file.body);
  }

  private verificationCtx(node: SpecNode): { sourceCount: number; allSourcesVerified: boolean } {
    const checks = verifySpecSources(node.sources, this.sourceRoot);
    return { sourceCount: node.sources.length, allSourcesVerified: allSourcesVerified(checks) };
  }

  /** Create or update a spec node. Idempotent: same id never duplicates. */
  upsert(node: SpecNode, opts: UpsertOptions = {}): { created: boolean } {
    this.ensureLoaded();
    const parsed = (() => {
      try {
        return parseSpecNode(node);
      } catch (error) {
        throw new SpecStoreError(`invalid spec node: ${(error as Error).message}`, "invalid");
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
        review: [...parsed.review, { at: today(), by: opts.by ?? "agent", action: "transition" as const }],
      };
      const gate = canTransition(existing.node.status, parsed.status, ctx);
      if (!gate.ok) {
        throw new SpecStoreError(
          `transition rejected: ${gate.reason} (${existing.node.status} -> ${parsed.status})`,
          "transition_rejected",
        );
      }
    }
    if (parsed.status === "confirmed") {
      const { sourceCount, allSourcesVerified } = this.verificationCtx(parsed);
      if (sourceCount === 0 || !allSourcesVerified) {
        throw new SpecStoreError(
          `transition rejected: ${sourceCount === 0 ? "no_sources" : "unverified_sources"}`,
          "transition_rejected",
        );
      }
    }
    const review: ReviewEvent[] = [
      ...(existing?.node.review ?? []),
      ...parsed.review,
      {
        at: today(),
        by: opts.by ?? "agent",
        action: created ? "create" : existing.node.status !== parsed.status ? "transition" : "edit",
        ...(opts.note !== undefined ? { note: opts.note } : {}),
      },
    ];
    const file: SpecFile = { node: { ...parsed, review }, body: opts.body ?? existing?.body ?? "" };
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
  transition(id: string, to: Status, opts: { by?: string; note?: string } = {}): SpecNode {
    this.ensureLoaded();
    const entry = this.entries.get(id);
    if (!entry) throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
    const from = entry.node.status;
    const pending: ReviewEvent = {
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
    const node: SpecNode = { ...entry.node, status: to, review: [...entry.node.review, pending] };
    this.entries.set(id, { ...entry, node });
    this.persist({ node, body: entry.body }, { action: "transition", by: opts.by ?? "agent", from, to, ...(opts.note !== undefined ? { note: opts.note } : {}) });
    return node;
  }

  /** Add a typed edge; the target must exist. Duplicate links are ignored. */
  link(id: string, edge: Edge): SpecNode {
    this.ensureLoaded();
    const entry = this.entries.get(id);
    if (!entry) throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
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
  unlink(id: string, edge: Edge): SpecNode {
    this.ensureLoaded();
    const entry = this.entries.get(id);
    if (!entry) throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
    const edges = entry.node.edges.filter((e) => !(e.type === edge.type && e.to === edge.to));
    const node = { ...entry.node, edges };
    this.entries.set(id, { ...entry, node });
    this.persist({ node, body: entry.body }, { action: "unlink", by: "agent" });
    return node;
  }

  /** Append a free-form review event. */
  note(id: string, entry: { by?: string; note: string; action?: ReviewEvent["action"] }): SpecNode {
    this.ensureLoaded();
    const current = this.entries.get(id);
    if (!current) throw new SpecStoreError(`unknown spec: ${id}`, "not_found");
    const review: ReviewEvent = {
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
  list(): SpecFile[] {
    this.ensureLoaded();
    return [...this.entries.values()]
      .map(({ path, node, body }) => ({ path, node, body }))
      .sort((a, b) => a.node.id.localeCompare(b.node.id))
      .map(({ node, body }) => ({ node, body }));
  }

  get(id: string): SpecNode | null {
    this.ensureLoaded();
    return this.entries.get(id)?.node ?? null;
  }

  /** Query by filter; uses the index when present, else an in-memory scan. */
  query(filter: SpecQueryFilter = {}): SpecNode[] {
    this.ensureLoaded();
    let ids: string[];
    if (this.index && existsSync(this.indexPath)) {
      ids = this.index.idsByFilter(filter);
    } else {
      ids = [...this.entries.values()]
        .filter(({ node }) => {
          if (filter.status && !filter.status.includes(node.status)) return false;
          if (filter.type && !filter.type.includes(node.type)) return false;
          if (filter.nature && !filter.nature.includes(node.nature)) return false;
          if (filter.missingEvidence && node.sources.length !== 0) return false;
          return true;
        })
        .map(({ node }) => node.id);
    }
    return ids
      .map((id) => this.entries.get(id)?.node)
      .filter((n): n is SpecNode => n !== undefined)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Full-text-ish search: index when present, else substring over id/title/body. */
  search(text: string, limit = 50): SpecNode[] {
    this.ensureLoaded();
    const needle = text.toLowerCase();
    let ids: string[];
    if (this.index && existsSync(this.indexPath)) {
      ids = this.index.searchIds(text, limit);
    } else {
      ids = [...this.entries.values()]
        .filter(({ node, body }) =>
          `${node.id}\n${node.title}\n${body}`.toLowerCase().includes(needle),
        )
        .map(({ node }) => node.id);
    }
    return ids
      .map((id) => this.entries.get(id)?.node)
      .filter((n): n is SpecNode => n !== undefined)
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit);
  }

  /** Counts per status/type. `unknown` items are always reported, never filtered. */
  counts(): { total: number; byStatus: Record<Status, number>; byType: Record<SpecType, number>; unknownCount: number } {
    this.ensureLoaded();
    const byStatus = Object.fromEntries(ALL_STATUS.map((s) => [s, 0])) as Record<Status, number>;
    const byType = Object.fromEntries(ALL_TYPES.map((t) => [t, 0])) as Record<SpecType, number>;
    for (const { node } of this.entries.values()) {
      byStatus[node.status] += 1;
      byType[node.type] += 1;
    }
    return { total: this.entries.size, byStatus, byType, unknownCount: byStatus.unknown };
  }

  /** Rebuild the derived index and graph export from the files. */
  rebuildIndex(): void {
    this.ensureLoaded();
    this.index?.close();
    this.index = SpecIndex.open(this.indexPath);
    this.index.rebuild([...this.entries.values()].map(({ path, node, body }) => ({ path, file: { node, body } })));
    mkdirSync(dirname(this.graphPath), { recursive: true });
    writeFileSync(
      this.graphPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          nodes: [...this.entries.values()].map(({ node }) => ({
            id: node.id,
            type: node.type,
            status: node.status,
            edges: node.edges,
          })),
        },
        null,
        2,
      ),
      "utf-8",
    );
  }

  close(): void {
    this.index?.close();
    this.index = null;
  }
}