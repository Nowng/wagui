import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import type { FactNode } from "../models/index.js";
import { computeDigest } from "../verify/digest.js";

// tree-sitter node bindings are CommonJS; load via createRequire to keep
// the package ESM-friendly without interop surprises.
const require_ = createRequire(import.meta.url);
const Parser = require_("tree-sitter");
const C = require_("tree-sitter-c");

type Node = {
  type: string;
  text: string;
  childCount: number;
  children: Node[];
  startPosition: { row: number };
  endPosition: { row: number };
  childForFieldName(name: string): Node | null;
  hasError: boolean;
};

let cachedParser: unknown = null;

function getParser(): InstanceType<typeof Parser> {
  if (!cachedParser) {
    const parser = new Parser();
    parser.setLanguage(C);
    cachedParser = parser;
  }
  return cachedParser;
}

function toPosix(p: string): string {
  return sep === "/" ? p : p.split(sep).join("/");
}

/** Find the first descendant of the given type (pre-order). */
function findFirst(node: Node, type: string): Node | null {
  if (node.type === type) return node;
  for (const child of node.children) {
    const hit = findFirst(child, type);
    if (hit) return hit;
  }
  return null;
}

function containsType(node: Node, type: string): boolean {
  return findFirst(node, type) !== null;
}

/** Name of a function_definition, or `anonymous@<line>` fallback. */
function functionName(fn: Node): string {
  const declarator = fn.children.find((c) => c.type === "function_declarator");
  const ident = declarator?.children.find((c) => c.type === "identifier");
  if (ident) return ident.text;
  // Pointer declarators and other shapes can lack a plain identifier.
  const anyIdent = findFirst(fn, "identifier");
  return anyIdent ? `${anyIdent.text}@${fn.startPosition.row + 1}` : `anonymous@${fn.startPosition.row + 1}`;
}

function macroName(node: Node): string {
  const byField = node.childForFieldName("name");
  if (byField) return byField.text;
  const ident = node.children.find((c) => c.type === "identifier");
  return ident ? ident.text : `anonymous@${node.startPosition.row + 1}`;
}

function includeName(node: Node): string {
  const lib = findFirst(node, "system_lib_string");
  if (lib) return lib.text;
  const str = findFirst(node, "string");
  return str ? str.text : `line:${node.startPosition.row + 1}`;
}

/** First 40 characters of the first line — used for block-fallback names. */
function blockName(node: Node): string {
  const firstLine = node.text.split("\n", 1)[0] ?? node.text;
  return firstLine.slice(0, 40);
}

function makeFact(
  absPath: string,
  repoRoot: string,
  kind: FactNode["kind"],
  name: string,
  startRow: number,
  endRow: number
): FactNode {
  const startLine = startRow + 1;
  const endLine = endRow + 1;
  return {
    id: `${kind}:${name}:${startLine}`,
    kind,
    name,
    file: toPosix(relative(repoRoot, absPath)),
    startLine,
    endLine,
    digest: computeDigest(absPath, startLine, endLine),
  };
}

/**
 * Extract facts (functions, macros, includes, degraded blocks) from one C file.
 *
 * Design rule: digest verifiability beats semantic completeness. When a
 * `#if*` block cannot be parsed reliably (contains parse errors and no
 * usable functions), the whole block degrades to a single `block` node
 * instead of being dropped or mis-parsed.
 *
 * @param absPath  Absolute path to the .c file.
 * @param repoRoot Repo root; fact `file` fields are POSIX-relative to it.
 */
export function extractCFacts(absPath: string, repoRoot: string): FactNode[] {
  const tree = getParser().parse(readFileSync(absPath, "utf-8"));
  const facts: FactNode[] = [];

  const visit = (node: Node): void => {
    // Never emit facts for ERROR nodes themselves, but DO recurse into
    // them: tree-sitter recovers valid declarations (e.g. whole functions)
    // inside ERROR subtrees, and skipping them loses real code. Found on
    // GNU sed execute.c, where one #if/#else/#endif with an unmatched `{`
    // in a branch wrapped ~800 lines — including execute_program — in a
    // single ERROR node.
    if (node.type !== "ERROR") {
      switch (node.type) {
      case "function_definition":
        facts.push(makeFact(absPath, repoRoot, "function", functionName(node), node.startPosition.row, node.endPosition.row));
        break;
      case "preproc_def":
      case "preproc_function_def":
        facts.push(makeFact(absPath, repoRoot, "macro", macroName(node), node.startPosition.row, node.endPosition.row));
        break;
      case "preproc_include":
        facts.push(makeFact(absPath, repoRoot, "include", includeName(node), node.startPosition.row, node.endPosition.row));
        break;
      case "preproc_ifndef":
      case "preproc_if":
      case "preproc_ifdef": {
        // Block-granularity fallback: only when the block is unreliable —
        // it has parse errors and yields no function facts.
        const hasFunctions = containsType(node, "function_definition");
        const subtreeHasError = node.children.some((c) => c.hasError) || containsError(node);
        if (!hasFunctions && subtreeHasError) {
          facts.push(makeFact(absPath, repoRoot, "block", blockName(node), node.startPosition.row, node.endPosition.row));
        }
        break;
      }
        default:
          break;
      }
    }
    for (const child of node.children) visit(child);
  };

  visit(tree.rootNode);
  return facts;
}

function containsError(node: Node): boolean {
  if (node.type === "ERROR") return true;
  return node.children.some(containsError);
}