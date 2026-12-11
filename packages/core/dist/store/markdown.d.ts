import type { SpecNode } from "../models/index.js";
export type SpecFile = {
    node: SpecNode;
    body: string;
};
/** Serialize a spec node plus markdown body to a file with YAML frontmatter. */
export declare function specToMarkdown(file: SpecFile): string;
/** Parse a spec file; throws on missing/invalid frontmatter or schema violation. */
export declare function markdownToSpec(text: string): SpecFile;
