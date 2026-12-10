import { ScriptCompiler } from "./src/script/compile.js";
import { runProgram, type Io } from "./src/execute.js";

const output: number[] = [];
const io: Io = {
  write(s: string) {
    for (let i = 0; i < s.length; i++) {
      output.push(s.charCodeAt(i));
    }
  },
  writeByte(b: number) {
    output.push(b);
  },
  readLine(): string | null {
    return null;
  },
};

const input = "a\nb\nc\n";
const inputBytes = new TextEncoder().encode(input);

const compiler = new ScriptCompiler({ programName: "sed" });
compiler.addScript("$p");
const program = compiler.finish();

console.log("Compiled program:", JSON.stringify(program.cmds, null, 2));

try {
  const result = runProgram(program, inputBytes, io, {
    noDefaultOutput: false,
    programName: "sed",
    inputFileName: "-",
  });
  console.log("Result:", result);
} catch (e) {
  console.error("Error:", e);
}

console.log("Output:", JSON.stringify(new TextDecoder().decode(new Uint8Array(output))));
console.log("Output bytes:", output);