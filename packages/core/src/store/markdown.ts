import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { parseSpecNode } from "../models/index.js";
import type { SpecNode } from "../models/index.js";

export type SpecFile = { node: SpecNode; body: string };

const FRONTMATTER_KEYS = [
  "id",
  "type",
  "ears",
  "status",
  "nature",
  "origin",
  "confidence",
  "title",
  "sources",
  "edges",
  "review",
] as const;

/** Serialize a spec node plus markdown body to a file with YAML frontmatter. */
export function specToMarkdown(file: SpecFile): string {
  const front: Record<string, unknown> = {};
  for (const key of FRONTMATTER_KEYS) {
    front[key] = file.node[key];
  }
  return `---\n${stringifyYaml(front)}---\n\n${file.body}`;
}

/** Parse a spec file; throws on missing/invalid frontmatter or schema violation. */
export function markdownToSpec(text: string): SpecFile {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) {
    throw new Error("invalid spec file: missing YAML frontmatter");
  }
  let raw: unknown;
  try {
    raw = parseYaml(match[1]);
  } catch (error) {
    throw new Error(`invalid spec file: malformed YAML: ${(error as Error).message}`);
  }
  try {
    const node = parseSpecNode(raw);
    const body = text.slice(match[0].length).replace(/^\n/, "");
    return { node, body };
  } catch (error) {
    throw new Error(`invalid spec file: ${(error as Error).message}`);
  }
}