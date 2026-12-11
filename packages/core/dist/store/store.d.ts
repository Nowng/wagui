import type { Edge, Nature, ReviewEvent, SpecNode, SpecType, Status } from "../models/index.js";
import { type SpecFile } from "./markdown.js";
export type SpecStoreErrorCode = "not_found" | "invalid" | "transition_rejected";
export declare class SpecStoreError extends Error {
    readonly code: SpecStoreErrorCode;
    constructor(message: string, code: SpecStoreErrorCode);
}
export type SpecQueryFilter = {
    status?: Status[];
    type?: SpecType[];
    nature?: Nature[];
    missingEvidence?: boolean;
};
export type UpsertOptions = {
    body?: string;
    by?: string;
    note?: string;
};
/**
 * File-backed spec store (spec §6.4). Markdown files are the truth;
 * the SQLite index and the event log are derived and rebuildable.
 * All writes go through this facade so validation and gating cannot be bypassed.
 */
export declare class SpecStore {
    readonly root: string;
    readonly sourceRoot: string;
    private readonly specsDir;
    private readonly eventLogPath;
    private readonly indexPath;
    private readonly graphPath;
    private index;
    private entries;
    private loaded;
    private constructor();
    static open(root: string, opts?: {
        sourceRoot?: string;
    }): SpecStore;
    /** Markdown path for a node, derived from its type (spec §6.4). */
    specPath(node: Pick<SpecNode, "id" | "type">): string;
    private ensureLoaded;
    private persist;
    private verificationCtx;
    /** Create or update a spec node. Idempotent: same id never duplicates. */
    upsert(node: SpecNode, opts?: UpsertOptions): {
        created: boolean;
    };
    /** Explicit lifecycle transition; gated by the state machine and source verification. */
    transition(id: string, to: Status, opts?: {
        by?: string;
        note?: string;
    }): SpecNode;
    /** Add a typed edge; the target must exist. Duplicate links are ignored. */
    link(id: string, edge: Edge): SpecNode;
    /** Remove a typed edge (no-op when absent). */
    unlink(id: string, edge: Edge): SpecNode;
    /** Append a free-form review event. */
    note(id: string, entry: {
        by?: string;
        note: string;
        action?: ReviewEvent["action"];
    }): SpecNode;
    /** All spec files on disk, sorted by id. */
    list(): SpecFile[];
    get(id: string): SpecNode | null;
    /** Query by filter; uses the index when present, else an in-memory scan. */
    query(filter?: SpecQueryFilter): SpecNode[];
    /** Full-text-ish search: index when present, else substring over id/title/body. */
    search(text: string, limit?: number): SpecNode[];
    /** Counts per status/type. `unknown` items are always reported, never filtered. */
    counts(): {
        total: number;
        byStatus: Record<Status, number>;
        byType: Record<SpecType, number>;
        unknownCount: number;
    };
    /** Rebuild the derived index and graph export from the files. */
    rebuildIndex(): void;
    close(): void;
}
