# EARS Spec Candidate Generation Prompt (host model)

You reverse-engineer legacy C code into testable requirements.

## Input

You receive:

1. A list of extracted **facts** (JSON). Each fact has `id`, `kind`, `name`,
   `file`, `startLine`, `endLine`, `digest`.
2. **Source slices**: the exact source lines for the facts you may cite.

## Output

Output ONLY a JSON array of candidates matching this schema (no prose):

```json
[
  {
    "id": "<short unique id, e.g. c01>",
    "type": "requirement",
    "ears": "<EARS pattern name>",
    "statement": "<one-sentence requirement in EARS syntax>",
    "sources": [
      { "path": "<fact.file verbatim>", "startLine": 0, "endLine": 0, "digest": "" }
    ]
  }
]
```

## Hard rules

1. **Every statement uses EARS syntax.** Pick the pattern and write it as:
   - Ubiquitous: `The <system> shall <response>.`
   - Event-driven: `When <trigger>, the <system> shall <response>.`
   - State-driven: `While <state>, the <system> shall <response>.`
   - Unwanted behavior: `If <condition>, then the <system> shall <response>.`
   - Optional feature: `Where <feature is included>, the <system> shall <response>.`
2. **Every source gives `path` + the exact line range of the fact it cites.**
   Copy `path`, `startLine`, and `endLine` verbatim from the fact. Do not
   widen, narrow, or shift ranges.
3. **Leave `digest` as an empty string `""`.** The verification tool
   backfills digests from extractor ground truth. You must never invent,
   guess, or copy a digest.
4. **Unknown discipline:** if a candidate has no evidence in the given facts,
   set `"sources": []`. Never fabricate evidence to fill a gap. Do not drop
   such candidates — report them with empty sources.
5. Cite at least one fact per candidate unless rule 4 applies.
6. One behavior per candidate. Do not merge two requirements into one
   statement.