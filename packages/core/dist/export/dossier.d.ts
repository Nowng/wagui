import type { Edge, Ears, Nature, Origin, Source, SpecType, Status } from "../models/index.js";
export interface DossierItem {
    id: string;
    type: SpecType;
    ears: Ears | null;
    status: Status;
    nature: Nature;
    origin: Origin;
    confidence: number;
    title: string;
    sources: Source[];
    edges: Edge[];
    body: string;
    relPath: string;
}
export interface GraphNode {
    id: string;
    type: string;
    status: string;
    edges: Edge[];
}
export interface DossierData {
    storeRoot: string;
    target: string;
    generatedAt: string;
    items: DossierItem[];
    counts: {
        total: number;
        byStatus: Record<Status, number>;
        byType: Record<SpecType, number>;
    };
    /** Optional; filled by the CLI from specs/_graph/graph.json — never by the loader itself. */
    graph?: {
        generatedAt: string;
        nodes: GraphNode[];
    };
}
/** Load all spec items from a store root (a directory containing `specs/`). */
export declare function loadDossierData(storeRoot: string): DossierData;
/** Render the markdown dossier: one index file plus per-module files. Deterministic for identical input. */
export declare function renderMarkdownDossier(data: DossierData, outDir: string): {
    index: string;
    modules: string[];
};
/** Render a single self-contained HTML file: inline CSS/JS/SVG, embedded data, no external references. */
export declare function renderHtmlDossier(data: DossierData): string;
export interface ExportDossierOptions {
    /** Destination directory; required (callers own their default paths). */
    outDir?: string;
    /** Which renderings to produce; default "both". */
    format?: "md" | "html" | "both";
    /** Injected timestamp for deterministic output; default new Date().toISOString(). */
    generatedAt?: string;
}
export interface ExportDossierResult {
    data: DossierData;
    /** Absolute paths written, in render order. */
    outputs: string[];
}
/**
 * Load a spec store and render the requested format(s) into outDir.
 * Shared by the CLI script and the wg_export_dossier MCP tool.
 * Fails loudly: missing outDir, invalid format, or a store root without
 * specs/ all throw — no silent empty dossier.
 */
export declare function exportDossier(storeRoot: string, opts?: ExportDossierOptions): ExportDossierResult;
