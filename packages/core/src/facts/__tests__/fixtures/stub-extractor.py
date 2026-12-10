#!/usr/bin/env python3
"""Minimal stdio extractor stub for scanWithExtractor tests (phase 3a-3 Task 5).

Reads JSON { repoRoot, files } on stdin, prints a FactNode[] on stdout: one
"function" fact per input file, with `file` a POSIX path relative to repoRoot
(the same contract extractors/python/extract.py follows in Task 6).
Kept outside the scanned fixture repo so it is never part of `files`.
"""
import json
import os
import sys

data = json.load(sys.stdin)
repo = data["repoRoot"]
facts = []
for path in data["files"]:
    rel = os.path.relpath(path, repo).replace(os.sep, "/")
    facts.append(
        {
            "id": "stub:%s:1" % rel,
            "kind": "function",
            "name": "stub_%s" % os.path.basename(rel),
            "file": rel,
            "startLine": 1,
            "endLine": 1,
            "digest": "sha256:stub",
        }
    )
sys.stdout.write(json.dumps(facts))