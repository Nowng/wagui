// T5 verification probe: run the REF GNU sed binary with exact argv and
// capture rc / stderr / stdout so the port's test pins are ground-truth.
// Usage: node spike/scripts/probe-sed-t5.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REF = new URL("../../implementations/sed/.reference/build/sed/sed", import.meta.url).pathname;
const INPUT = Buffer.from("x\n", "latin1");

// [label, argv (after binary), stdin?]
const cases = [
  // --- error pins: rc1 "sed: -e expression #1, char C: msg" ---
  ["colon-nolabel", ["-e", ":"]],
  ["brace-open", ["-e", "{"]],
  ["brace-open-p", ["-e", "{ p"]],
  ["brace-close-alone", ["-e", "}"]],
  ["brace-close-addr", ["-e", "1}"]],
  ["subst-backref2", ["-e", "s/a/\\2/"]],
  ["y-diff-lengths", ["-e", "y/ab/c/"]],
  ["addr-only", ["-e", "1"]],
  ["extra-char", ["-e", "1px"]],
  ["double-bang", ["-e", "1!!p"]],
  ["comment-addr", ["-e", "1#x"]],
  ["plus-first-addr", ["-e", "+2p"]],
  ["addr-zero", ["-e", "0p"]],
  ["comma-again", ["-e", "1,p"]],
  ["addr-regex-unterminated", ["-e", "/abc"]],
  ["subst-2g", ["-e", "s/a/b/ggg"]],
  ["subst-num-zero", ["-e", "s/a/b/0"]],
  ["subst-unknown-opt", ["-e", "s/a/b/x"]],
  ["subst-unterminated", ["-e", "s/a/b"]],
  ["unknown-cmd-zz", ["-e", "zz"]],
  ["unknown-cmd-comma3", ["-e", "1,2,3p"]],
  ["w-missing-fname", ["-e", "w"]],
  ["r-missing-fname", ["-e", "r"]],
  ["q-two-addrs", ["-e", "1,2q"]],
  ["p-then-char", ["-e", "1p2"]],
  ["v-99", ["-e", "v 99.0"]],
  ["v-5", ["-e", "v 5.0"]],
  ["v-100", ["-e", "v 100"]],
  ["v-abc", ["-e", "v abc"]],
  ["v-1.0", ["-e", "v 1.0"]],
  // --- rc0 pins ---
  ["v-4.0", ["-e", "v 4.0"]],
  ["v-4.8", ["-e", "v 4.8"]],
  ["v-4.9", ["-e", "v 4.9"]],
  ["range-reversed", ["-e", "5,3d"]],
  ["l5", ["-e", "l5"]],
  ["q-plain", ["-e", "q"]],
  ["q5", ["-e", "q5"]],
  ["a-text-space", ["-e", "a text"]],
  ["a-backslash-only", ["-e", "a\\"]],
  ["a-backslash-text", ["-e", "a\\text"]],
  ["a-double-backslash-text", ["-e", "a\\\\text"]],
  ["i-text", ["-e", "i\\text"]],
  ["c-text", ["-e", "c\\text"]],
  ["r-nonexistent", ["-e", "R nonexistent"]],
  ["r0-f", ["-e", "0r nonexistent-file-xyz"]],
  ["zero-regex-addr2", ["-e", "0,/x/p"]],
  ["zero-mod", ["-e", "0~2p"]],
  ["hash-n-quirk", ["-e", "#n"], Buffer.from("1\n", "latin1")],
  ["semicolon-after-addr", ["-e", "1;  p;"]],
  ["multiline-script", ["-e", "1\np"]],
  // --- multi -e: pending flush across scripts ---
  ["a-bslash-then-e", ["-e", "a\\", "-e", "text"]],
  ["empty-e-after-a", ["-e", "a\\", "-e", ""]],
  // --- jump/label ---
  ["jump-nonexistent", ["-e", "b nonexistent"]],
  ["label-jump-ok", ["-e", ":a", "-e", "2b a"]],
  ["l-plain", ["-e", "l"]],
  ["l5-line1", ["-e", "1l5"]],
  // --- posix variants ---
  ["posix-q5", ["--posix", "-e", "q5"]],
  ["posix-addr-I", ["--posix", "-e", "/a/I"]],
  ["posix-a-text-space", ["--posix", "-e", "a text"]],
  ["posix-a-newline-text", ["--posix", "-e", "a\ntext"]],
  ["posix-l5", ["--posix", "-e", "l5"]],
  ["posix-s-a-b-I", ["--posix", "-e", "s/a/b/I"]],
  // --- round 2: empty regex, sandbox, file mode, multi-e error, blocks ---
  ["empty-regex-addr", ["-e", "//"]],
  ["empty-regex-addr-I", ["-e", "//I"]],
  ["subst-empty-regex", ["-e", "s//b/"]],
  ["subst-nested-groups", ["-e", "s/(a(b))/\\2/"]],
  ["subst-group-ok", ["-e", "s/(a)/\\1/"]],
  ["v-4.10", ["-e", "v 4.10"]],
  ["v-4.10.1", ["-e", "v 4.10.1"]],
  ["v-4.1", ["-e", "v 4.1"]],
  ["sandbox-e", ["--sandbox", "-e", "e"]],
  ["sandbox-r", ["--sandbox", "-e", "r f"]],
  ["sandbox-subst-e", ["--sandbox", "-e", "s/a/b/e"]],
  ["sandbox-w", ["--sandbox", "-e", "w /dev/null"]],
  ["multi-e-error", ["-e", "p", "-e", "zz"]],
  ["y-tab-normalized", ["-e", "y/\\t/x/"]],
  ["block-p", ["-e", "1{p}"]],
  ["t-plain", ["-e", "t"]],
  ["T-nonexistent", ["-e", "T nonexistent"]],
  // --- round 3: normalize_text + address quirks (od-verified) ---
  ["a-2bslash-text", ["-e", "a\\\\text"]], // out = x \n TAB e x t \n (JSON \\t = real TAB)
  ["num-mod-zero-step", ["-e", "1~0p"]], // NUM 1 quirk: ~0 consumed, type stays NUM
  ["plus-zero-addr", ["-e", "+0p"]], // step 0 -> type NULL, compiles as null-addr p
  ["v-empty-label", ["-e", "v"]], // empty label compares "4.0" -> ok, EXTENDED
];

// file-mode pins: tmp script files
const dir = mkdtempSync(join(tmpdir(), "sed-probe-"));
const f1 = join(dir, "cmd1");
writeFileSync(f1, "p\n@\n", "latin1");
const f2 = join(dir, "cmd2");
writeFileSync(f2, "#n\n", "latin1");
cases.push(
  ["file-unknown-cmd", ["-f", f1]],
  ["file-hash-n-quirk", ["-f", f2], Buffer.from("1\n", "latin1")],
);

const esc = (s) => JSON.stringify(Buffer.from(s, "latin1").toString("utf8"));

for (const [label, argv, stdin] of cases) {
  const r = spawnSync(REF, argv, { input: stdin ?? INPUT });
  const out = esc(r.stdout.toString("latin1"));
  const err = esc(r.stderr.toString("latin1"));
  console.log(`${label}\trc=${r.status}\tout=${out}\terr=${err}`);
}