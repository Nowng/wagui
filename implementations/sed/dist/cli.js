import { versionLine } from "./version.js";
import { ScriptCompiler } from "./script/compile.js";
import { runProgram } from "./execute.js";
import { readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
function printUsage(stream) {
    const out = stream === "stdout" ? process.stdout : process.stderr;
    out.write(`Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...

  -n, --quiet, --silent
                 suppress automatic printing of pattern space
      --debug
                 annotate program execution
  -e script, --expression=script
                 add the script to the commands to be executed
  -f script-file, --file=script-file
                 add the contents of script-file to the commands to be executed
  -i[SUFFIX], --in-place[=SUFFIX]
                 edit files in place (makes backup if SUFFIX supplied)
  -l N, --line-length=N
                 specify the desired line-wrap length for the 'l' command
      --posix
                 disable all GNU extensions.
  -E, -r, --regexp-extended
                 use extended regular expressions in the script
  -s, --separate
                 consider files as separate rather than as a single,
                 continuous long stream.
      --sandbox
                 operate in sandbox mode (disable e/r/w commands).
  -u, --unbuffered
                 load minimal amounts of data from the input files and flush
                 the output buffers more often
  -z, --null-data
                 separate lines by NUL characters
      --help     display this help and exit
      --version  output version information and exit

If no -e, --expression, -f, or --file option is given, then the first
non-option argument is taken as the sed script to interpret.  All
remaining arguments are names of input files; if no input files are
specified, then the standard input is read.

`);
}
export function run(argv) {
    if (argv[0] === "--version" || argv[0] === "-V") {
        process.stdout.write(versionLine() + "\nwagui sed — spec-driven reimplementation; not GNU sed.\n");
        return 0;
    }
    if (argv[0] === "--help") {
        printUsage("stdout");
        return 0;
    }
    // Parse arguments.
    let noDefaultOutput = false;
    let debug = false;
    let extendedRegex = false;
    let sandbox = false;
    let inplaceMode = false;
    let backupSuffix = null;
    let nulDelimiter = false;
    let posixMode = false;
    const scripts = [];
    const inputFiles = [];
    let i = 0;
    while (i < argv.length) {
        const arg = argv[i];
        if (arg === "-n" || arg === "--quiet" || arg === "--silent") {
            noDefaultOutput = true;
            i++;
        }
        else if (arg === "--debug") {
            debug = true;
            i++;
        }
        else if (arg === "-e" || arg === "--expression") {
            if (i + 1 >= argv.length) {
                process.stderr.write("sed: option requires an argument -- 'e'\n");
                return 2;
            }
            scripts.push(argv[i + 1]);
            i += 2;
        }
        else if (arg === "-f" || arg === "--file") {
            if (i + 1 >= argv.length) {
                process.stderr.write("sed: option requires an argument -- 'f'\n");
                return 2;
            }
            const scriptFile = argv[i + 1];
            if (!existsSync(scriptFile)) {
                process.stderr.write(`sed: couldn't open file ${scriptFile}: No such file or directory\n`);
                return 4;
            }
            try {
                const content = readFileSync(scriptFile, "utf8");
                scripts.push(content);
            }
            catch (e) {
                process.stderr.write(`sed: couldn't open file ${scriptFile}: ${e.message}\n`);
                return 4;
            }
            i += 2;
        }
        else if (arg === "-E" || arg === "-r" || arg === "--regexp-extended") {
            extendedRegex = true;
            i++;
        }
        else if (arg === "--posix") {
            posixMode = true;
            i++;
        }
        else if (arg === "--sandbox") {
            sandbox = true;
            i++;
        }
        else if (arg === "-z" || arg === "--null-data") {
            nulDelimiter = true;
            i++;
        }
        else if (arg === "-i" || arg.startsWith("-i") || arg === "--in-place") {
            inplaceMode = true;
            if (arg === "--in-place") {
                // --in-place with optional =SUFFIX (next arg)
                if (i + 1 < argv.length && argv[i + 1].startsWith("=")) {
                    backupSuffix = argv[i + 1].slice(1); // Remove the =
                    i++;
                }
                // Otherwise, -i without suffix doesn't consume next arg.
            }
            else if (arg.length > 2 && arg !== "-i") {
                // -i[SUFFIX] (suffix attached to flag)
                backupSuffix = arg.slice(2);
            }
            i++;
        }
        else if (arg === "--") {
            i++;
            break;
        }
        else if (arg.startsWith("-")) {
            process.stderr.write(`sed: unrecognized option '${arg}'\n`);
            printUsage("stderr");
            return 1;
        }
        else {
            // Bare operand: first is script (if no -e/-f), rest are input files.
            if (scripts.length === 0) {
                scripts.push(arg);
            }
            else {
                inputFiles.push(arg);
            }
            i++;
        }
    }
    // Collect remaining args after -- as input files (or scripts if none yet).
    while (i < argv.length) {
        if (scripts.length === 0) {
            scripts.push(argv[i]);
        }
        else {
            inputFiles.push(argv[i]);
        }
        i++;
    }
    if (scripts.length === 0) {
        process.stderr.write("sed: no script given\n");
        return 2;
    }
    // Compile script.
    const compiler = new ScriptCompiler({
        programName: "sed",
        extended: extendedRegex,
        posix: posixMode,
    });
    try {
        for (const script of scripts) {
            compiler.addScript(script);
        }
        const program = compiler.finish();
        // Create Io for writing output (shared across all files).
        const io = {
            write(s) {
                process.stdout.write(s);
            },
            writeByte(b) {
                process.stdout.write(String.fromCharCode(b));
            },
            readLine() {
                // Not used in current implementation.
                return null;
            },
            readFile(path) {
                try {
                    const data = readFileSync(path);
                    return new Uint8Array(data);
                }
                catch {
                    return null;
                }
            },
            writeFile(path, data) {
                const { writeFileSync } = require("node:fs");
                writeFileSync(path, data);
            },
            appendFile(path, data) {
                const { appendFileSync } = require("node:fs");
                appendFileSync(path, data);
            },
        };
        // Process each file separately (per-file pattern space reset).
        if (inputFiles.length > 0) {
            let exitCode = 0;
            for (const file of inputFiles) {
                try {
                    const data = readFileSync(file);
                    const input = new Uint8Array(data);
                    if (inplaceMode) {
                        // In-place editing: capture output, then write back to file.
                        const outputChunks = [];
                        const inplaceIo = {
                            ...io,
                            write(s) {
                                outputChunks.push(s);
                            },
                            writeByte(b) {
                                outputChunks.push(String.fromCharCode(b));
                            },
                        };
                        const result = runProgram(program, input, inplaceIo, {
                            noDefaultOutput,
                            programName: "sed",
                            inputFileName: file,
                            debug,
                            sandbox,
                            nulDelimiter,
                        });
                        if (result.exitCode !== 0) {
                            exitCode = result.exitCode;
                            continue;
                        }
                        // Write output back to file.
                        const outputData = new Uint8Array(Buffer.from(outputChunks.join(""), "utf8"));
                        // Create backup if suffix provided.
                        if (backupSuffix !== null) {
                            const backupPath = file + backupSuffix;
                            copyFileSync(file, backupPath);
                        }
                        // Write modified content back to original file.
                        writeFileSync(file, outputData);
                    }
                    else {
                        // Normal mode: write to stdout.
                        const result = runProgram(program, input, io, {
                            noDefaultOutput,
                            programName: "sed",
                            inputFileName: file,
                            debug,
                            sandbox,
                            nulDelimiter,
                        });
                        if (result.exitCode !== 0) {
                            exitCode = result.exitCode;
                        }
                    }
                }
                catch (e) {
                    process.stderr.write(`sed: can't read ${file}: No such file or directory\n`);
                    return 1;
                }
            }
            return exitCode;
        }
        else {
            // Read from stdin.
            let input;
            try {
                const stdinBuffer = readFileSync(0); // fd 0 = stdin
                input = new Uint8Array(stdinBuffer);
            }
            catch (e) {
                // If stdin is empty or not available, use empty input.
                input = new Uint8Array(0);
            }
            const result = runProgram(program, input, io, {
                noDefaultOutput,
                programName: "sed",
                inputFileName: "-",
                debug,
                sandbox,
                nulDelimiter,
            });
            return result.exitCode;
        }
    }
    catch (e) {
        if (e instanceof Error) {
            // Format error like GNU sed: "sed: -e expression #N, char M: <msg>"
            process.stderr.write(`sed: ${e.message}\n`);
        }
        return 1;
    }
}
