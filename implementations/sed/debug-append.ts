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
compiler.addScript("a\\APPENDED");
const program = compiler.finish();

const cmd = program.cmds[0];
if (cmd.x.kind === "text") {
  console.log("Append text bytes:", Array.from(cmd.x.text));
  console.log("Append text length:", cmd.x.textLength);
  console.log("Append text string:", JSON.stringify(new TextDecoder().decode(cmd.x.text.slice(0, cmd.x.textLength))));
}

try {
  runProgram(program, inputBytes, io, { noDefaultOutput: false, programName: "sed", inputFileName: "-" });
} catch (e) {
  console.error("Error:", e);
}

console.log("Output bytes:", output);
console.log("Output string:", JSON.stringify(new TextDecoder().decode(new Uint8Array(output))));
console.log("Output length:", output.length);
