import { ScriptCompiler } from "./src/script/compile.js";
import { runProgram, type Io } from "./src/execute.js";

const output: number[] = [];
const io: Io = {
  write(s: string) {
    for (let i = 0; i < s.length; i++) output.push(s.charCodeAt(i));
  },
  writeByte(b: number) { output.push(b); },
  readLine(): string | null { return null; },
};

const input = "a\nb\n";
const inputBytes = new TextEncoder().encode(input);

const compiler = new ScriptCompiler({ programName: "sed" });
compiler.addScript("1i\\INSERTED");
const program = compiler.finish();

console.log("Program commands:", program.cmds.length);
for (let i = 0; i < program.cmds.length; i++) {
  const cmd = program.cmds[i];
  console.log(`Command ${i}:`, cmd.cmd, "addr:", cmd.a1, cmd.a2, "bang:", cmd.bang);
  if (cmd.x.kind === "text") {
    console.log("  text:", JSON.stringify(new TextDecoder().decode(cmd.x.text.slice(0, cmd.x.textLength))));
  }
}

try {
  runProgram(program, inputBytes, io, { noDefaultOutput: false, programName: "sed", inputFileName: "-" });
} catch (e) {
  console.error("Error:", e);
}

console.log("Output bytes:", output);
console.log("Output string:", JSON.stringify(new TextDecoder().decode(new Uint8Array(output))));
