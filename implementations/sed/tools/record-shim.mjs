#!/usr/bin/env node
// record-shim.mjs — passthrough wrapper that records every invocation as a CharRecord JSONL line.
//
// Usage: node record-shim.mjs --real BINARY --log CORPUS.jsonl -- <args...>
//
// Behavior (plan Task 5):
//   1. read stdin to EOF (sync, NUL-safe; skipped for TTY stdin)
//   2. spawn BINARY with same args/stdin/cwd, capture stdout/stderr/exit
//   3. snapshot regular-file args (skipping values of -e/-f/--expression/--file;
//      >4 MiB files are skipped with a stderr notice, record still written)
//   4. append one CharRecord JSONL line (id = sha256 over {argv, stdin, files sorted
//      by origPath} — same recipe as charlib.makeRecordId; source "testsuite")
//   5. replay captured stdout/stderr verbatim, exit with BINARY's exit code
//
// Pure node, no dependencies, no TS. Used by `characterize.ts record` via a PATH shim.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, readSync, statSync, writeSync } from "node:fs";

const SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;
const SCRIPT_FLAG_VALUES = new Set(["-e", "-f", "--expression", "--file"]);

function usage(msg) {
  process.stderr.write(`record-shim: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { real: null, log: null };
  let i = 0;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      i++;
      break;
    }
    if (a === "--real") {
      if (i + 1 >= argv.length) usage("--real needs a value");
      opts.real = argv[++i];
      continue;
    }
    if (a === "--log") {
      if (i + 1 >= argv.length) usage("--log needs a value");
      opts.log = argv[++i];
      continue;
    }
    usage(`unknown option ${a}`);
  }
  return { opts, args: argv.slice(i) };
}

// Sync read of fd 0 to EOF. Pipes/files behave; TTY stdin is skipped (would block).
function readStdinSync() {
  if (process.stdin.isTTY) return Buffer.alloc(0);
  const chunks = [];
  const buf = Buffer.alloc(65536);
  for (;;) {
    let bytes;
    try {
      bytes = readSync(0, buf, 0, buf.length, null);
    } catch {
      break; // closed/invalid fd -> treat as empty stdin
    }
    if (bytes === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, bytes)));
  }
  return Buffer.concat(chunks);
}

function snapshotFiles(args) {
  const files = [];
  for (let i = 0; i < args.length; i++) {
    const p = args[i];
    if (i > 0 && SCRIPT_FLAG_VALUES.has(args[i - 1])) continue; // value of -e/-f/... is a script, not data
    if (p.startsWith("-")) continue;
    let st;
    try {
      st = statSync(p);
    } catch {
      continue; // not a path that exists here
    }
    if (!st.isFile()) continue;
    if (st.size > SNAPSHOT_MAX_BYTES) {
      process.stderr.write(`snapshot skipped (size): ${p}\n`);
      continue;
    }
    files.push({ origPath: p, content: readFileSync(p).toString("base64") });
  }
  return files;
}

function makeRecordId(args, stdinB64, files) {
  const sorted = [...files].sort((a, b) =>
    a.origPath < b.origPath ? -1 : a.origPath > b.origPath ? 1 : 0,
  );
  return createHash("sha256").update(JSON.stringify({ argv: args, stdin: stdinB64, files: sorted })).digest("hex");
}

const { opts, args } = parseArgs(process.argv.slice(2));
if (!opts.real || !opts.log) usage("need --real BINARY and --log CORPUS.jsonl");

const stdinBuf = readStdinSync();

// Async spawn (not spawnSync+input): when the child exits without draining stdin
// (e.g. `sed in.txt` with piped data), the stdin write EPIPEs — spawnSync surfaces
// that as a fatal spawn error, but here it is a normal run and must pass through.
const child = spawn(opts.real, args, { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] });
child.stdin.on("error", () => {}); // child closed stdin early — normal, swallow EPIPE
if (!process.stdin.isTTY) child.stdin.end(stdinBuf);
else child.stdin.end();

const outChunks = [];
let outLen = 0;
const errChunks = [];
let errLen = 0;
child.stdout.on("data", (c) => {
  outChunks.push(c);
  outLen += c.length;
});
child.stderr.on("data", (c) => {
  errChunks.push(c);
  errLen += c.length;
});
child.on("error", (e) => {
  process.stderr.write(`record-shim: spawn failed: ${e.message}\n`);
  process.exit(127);
});

child.on("close", (status) => {
  // Signal-kill has no numeric exit status; fall back to 1 (never seen in testsuite runs).
  const exitCode = status !== null ? status : 1;
  const stdout = Buffer.concat(outChunks, outLen);
  const stderr = Buffer.concat(errChunks, errLen);

  // Passthrough first (sync writes — no truncation), then the record append.
  if (stdout.length > 0) writeSync(1, stdout);
  if (stderr.length > 0) writeSync(2, stderr);

  const stdinB64 = stdinBuf.toString("base64");
  const files = snapshotFiles(args);
  const record = {
    id: makeRecordId(args, stdinB64, files),
    argv: args,
    stdin: stdinB64,
    exitCode,
    stdout: stdout.toString("base64"),
    stderr: stderr.toString("base64"),
    files,
    source: "testsuite",
    recordedAt: new Date().toISOString(),
  };
  try {
    appendFileSync(opts.log, JSON.stringify(record) + "\n");
  } catch (err) {
    process.stderr.write(`record-shim: record failed: ${err.message}\n`);
  }

  process.exit(exitCode);
});