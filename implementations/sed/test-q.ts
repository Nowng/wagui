import { runProgram } from "./src/execute.js";

const program = "2q";
const input = "a\nb\nc\n";

const result = runProgram(program, input);
console.log("Output:", JSON.stringify(result.output));
console.log("Exit code:", result.exitCode);
console.log("Expected:", JSON.stringify("a\nb\n"));
