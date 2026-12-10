import { ScriptCompiler } from "./src/script/compile.js";

const compiler = new ScriptCompiler({ programName: "sed" });
compiler.addScript("a\\APPENDED");
const program = compiler.finish();

console.log("Compiled program:", JSON.stringify(program.cmds, null, 2));

const cmd = program.cmds[0];
if (cmd.x.kind === "text") {
  console.log("Text bytes:", Array.from(cmd.x.text));
  console.log("Text length:", cmd.x.textLength);
  console.log("Text as string:", new TextDecoder().decode(cmd.x.text.slice(0, cmd.x.textLength)));
}