import type { Nature, Origin, SpecNode, SpecType, Status } from "../models/index.js";
import type { SpecFile } from "./markdown.js";
export type SpecFilter = {
    status?: Status[];
    type?: SpecType[];
    nature?: Nature[];
    origin?: Origin[];
    missingEvidence?: boolean;
};
type RebuildEntry = {
    path: string;
    file: SpecFile;
};
/**
 * Derived SQLite index (spec §6.4). Rebuildable: files are the truth,
 * deleting the db and calling rebuild() restores full query capability.
 */
export declare class SpecIndex {
    private db;
    private constructor();
    static open(dbPath: string): SpecIndex;
    /** Replace all rows from the given files inside one transaction. */
    rebuild(entries: RebuildEntry[]): void;
    upsert(node: SpecNode, path: string, body?: string): void;
    remove(id: string): void;
    private deleteRows;
    idsByFilter(filter: SpecFilter): string[];
    /** Full-text search; the query is tokenized into OR-ed safe terms. */
    searchIds(text: string, limit?: number): string[];
    close(): void;
    private insert;
}
export {};
