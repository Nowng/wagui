import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Nature, Origin, SpecNode, SpecType, Status } from "../models/index.js";
import type { SpecFile } from "./markdown.js";

export type SpecFilter = {
  status?: Status[];
  type?: SpecType[];
  nature?: Nature[];
  origin?: Origin[];
  missingEvidence?: boolean;
};

type RebuildEntry = { path: string; file: SpecFile };

/**
 * Derived SQLite index (spec §6.4). Rebuildable: files are the truth,
 * deleting the db and calling rebuild() restores full query capability.
 */
export class SpecIndex {
  private db: Database.Database;

  private constructor(db: Database.Database) {
    this.db = db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS spec (
        id TEXT PRIMARY KEY,
        file TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL,
        nature TEXT NOT NULL,
        origin TEXT NOT NULL,
        confidence REAL NOT NULL,
        title TEXT NOT NULL,
        sources_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS spec_edge (
        id TEXT NOT NULL,
        edge_type TEXT NOT NULL,
        to_id TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS spec_fts USING fts5(id UNINDEXED, title, body);
    `);
  }

  static open(dbPath: string): SpecIndex {
    mkdirSync(dirname(dbPath), { recursive: true });
    return new SpecIndex(new Database(dbPath));
  }

  /** Replace all rows from the given files inside one transaction. */
  rebuild(entries: RebuildEntry[]): void {
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM spec; DELETE FROM spec_edge; DELETE FROM spec_fts;");
      for (const entry of entries) {
        this.insert(entry.file.node, entry.path, entry.file.body);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  upsert(node: SpecNode, path: string, body = ""): void {
    this.db.exec("BEGIN");
    try {
      this.deleteRows(node.id);
      this.insert(node, path, body);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  remove(id: string): void {
    this.deleteRows(id);
  }

  private deleteRows(id: string): void {
    // db.exec() takes no parameters; each statement needs its own prepared run.
    this.db.prepare("DELETE FROM spec WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM spec_edge WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM spec_fts WHERE id = ?").run(id);
  }

  idsByFilter(filter: SpecFilter): string[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter.status && filter.status.length > 0) {
      clauses.push(`status IN (${filter.status.map(() => "?").join(",")})`);
      params.push(...filter.status);
    }
    if (filter.type && filter.type.length > 0) {
      clauses.push(`type IN (${filter.type.map(() => "?").join(",")})`);
      params.push(...filter.type);
    }
    if (filter.nature && filter.nature.length > 0) {
      clauses.push(`nature IN (${filter.nature.map(() => "?").join(",")})`);
      params.push(...filter.nature);
    }
    if (filter.origin && filter.origin.length > 0) {
      clauses.push(`origin IN (${filter.origin.map(() => "?").join(",")})`);
      params.push(...filter.origin);
    }
    if (filter.missingEvidence) {
      clauses.push(`sources_json = '[]'`);
    }
    const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db.prepare(`SELECT id FROM spec${where} ORDER BY id`).all(...params) as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  /** Full-text search; the query is tokenized into OR-ed safe terms. */
  searchIds(text: string, limit = 50): string[] {
    const tokens = text
      .split(/[^A-Za-z0-9_]+/)
      .filter((t) => t.length > 0)
      .map((t) => `"${t}"`);
    if (tokens.length === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT f.id FROM spec_fts f JOIN spec s ON s.id = f.id WHERE spec_fts MATCH ? ORDER BY rank LIMIT ?`,
      )
      .all(tokens.join(" OR "), limit) as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  close(): void {
    this.db.close();
  }

  private insert(node: SpecNode, path: string, body: string): void {
    this.db
      .prepare(
        `INSERT INTO spec (id, file, type, status, nature, origin, confidence, title, sources_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        node.id,
        path,
        node.type,
        node.status,
        node.nature,
        node.origin,
        node.confidence,
        node.title,
        JSON.stringify(node.sources),
      );
    const insertEdge = this.db.prepare(`INSERT INTO spec_edge (id, edge_type, to_id) VALUES (?, ?, ?)`);
    for (const edge of node.edges) {
      insertEdge.run(node.id, edge.type, edge.to);
    }
    this.db
      .prepare(`INSERT INTO spec_fts (id, title, body) VALUES (?, ?, ?)`)
      .run(node.id, node.title, body);
  }
}