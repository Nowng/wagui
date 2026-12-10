#!/usr/bin/env python3
"""wagui-python-ast: stdlib-ast fact extractor for Python.

Protocol (see extractors/python/manifest.json): reads JSON
{ "repoRoot": str, "files": string[] } on stdin, prints a FactNode[] JSON
array on stdout. `files` entries may be POSIX paths relative to repoRoot or
absolute; the fact `file` field is always normalized to a POSIX path
relative to repoRoot (matching the tree-sitter scanner's contract, so
coverage/drift matching against source-root-relative citations works).

Emits one fact per FunctionDef / AsyncFunctionDef (kind "function") and
ClassDef (kind "class") at any nesting depth. Decorator lines are NOT part
of a function's startLine (ast semantics: node.lineno is the `def` line).

Digests mirror the TypeScript computeDigest contract exactly:
  CRLF -> LF, split on "\n", 1-based inclusive bounds check, slice,
  per-line trailing-whitespace trim, "\n".join, "sha256:" + hex digest.

Any error goes to stderr with exit(1); the caller (runExtractor) wraps it
as "extractor <name> failed: ...".
"""
import ast
import hashlib
import json
import os
import sys


def compute_digest(abs_path, start_line, end_line):
    """Content fingerprint of a 1-based inclusive line range (computeDigest parity)."""
    with open(abs_path, "r", encoding="utf-8") as fh:
        text = fh.read().replace("\r\n", "\n")
    lines = text.split("\n")
    if not (1 <= start_line <= end_line <= len(lines)):
        raise ValueError(
            "line range %d-%d out of bounds (file has %d lines)"
            % (start_line, end_line, len(lines))
        )
    body = "\n".join(line.rstrip() for line in lines[start_line - 1 : end_line])
    return "sha256:" + hashlib.sha256(body.encode("utf-8")).hexdigest()


def facts_for(repo_root, entry):
    """Parse one file and collect its definition facts."""
    abs_path = entry if os.path.isabs(entry) else os.path.join(repo_root, entry)
    rel_path = os.path.relpath(abs_path, repo_root).replace(os.sep, "/")
    with open(abs_path, "r", encoding="utf-8") as fh:
        tree = ast.parse(fh.read(), filename=abs_path)
    facts = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            kind = "function"
        elif isinstance(node, ast.ClassDef):
            kind = "class"
        else:
            continue
        facts.append(
            {
                "id": "%s:%s:%d" % (kind, node.name, node.lineno),
                "kind": kind,
                "name": node.name,
                "file": rel_path,
                "startLine": node.lineno,
                "endLine": node.end_lineno,
                "digest": compute_digest(abs_path, node.lineno, node.end_lineno),
            }
        )
    return facts


def main():
    data = json.load(sys.stdin)
    repo_root = data["repoRoot"]
    facts = []
    for entry in data["files"]:
        facts.extend(facts_for(repo_root, entry))
    facts.sort(key=lambda f: (f["file"], f["startLine"], f["name"]))
    sys.stdout.write(json.dumps(facts))


if __name__ == "__main__":
    try:
        main()
    except Exception as err:  # protocol: any failure is stderr + exit(1)
        sys.stderr.write("%s\n" % err)
        sys.exit(1)