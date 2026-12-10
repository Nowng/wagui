// Stdio extractor CLI: reads JSON { repoRoot, files } on stdin, prints FactNode[] on stdout.
// Run via tsx (plain node cannot execute TypeScript): pnpm exec tsx annotation-cli.ts
import { readFileSync } from "node:fs";
import { extname, relative } from "node:path";
import { extractAnnotations } from "./annotation.js";

const input = JSON.parse(readFileSync(0, "utf-8")) as { repoRoot: string; files: string[] };
const facts = input.files
  .filter((f) => [".c", ".h"].includes(extname(f)))
  .flatMap((f) => extractAnnotations(readFileSync(f, "utf-8"), relative(input.repoRoot, f), f));
process.stdout.write(JSON.stringify(facts));