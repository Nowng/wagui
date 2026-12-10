/**
 * File I/O and multi-file processing for sed.
 * Mirrors sed/execute.c process_files, open_next_file, read_file_line.
 */

import { readFileSync, writeFileSync, existsSync, renameSync, statSync, unlinkSync } from "node:fs";
import { dirname, basename } from "node:path";

/**
 * File I/O abstraction for testability.
 */
export interface FileIo {
  readFile(path: string): Uint8Array | null;
  writeFile(path: string, data: Uint8Array): void;
  appendFile(path: string, data: Uint8Array): void;
  exists(path: string): boolean;
  stat(path: string): { size: number; isFile(): boolean } | null;
  rename(oldPath: string, newPath: string): void;
  unlink(path: string): void;
}

/**
 * Default file I/O implementation using Node.js fs.
 */
export const defaultFileIo: FileIo = {
  readFile(path: string): Uint8Array | null {
    try {
      const data = readFileSync(path);
      return new Uint8Array(data);
    } catch {
      return null;
    }
  },
  writeFile(path: string, data: Uint8Array): void {
    writeFileSync(path, data);
  },
  appendFile(path: string, data: Uint8Array): void {
    const { appendFileSync } = require("node:fs");
    appendFileSync(path, data);
  },
  exists(path: string): boolean {
    return existsSync(path);
  },
  stat(path: string): { size: number; isFile(): boolean } | null {
    try {
      return statSync(path);
    } catch {
      return null;
    }
  },
  rename(oldPath: string, newPath: string): void {
    renameSync(oldPath, newPath);
  },
  unlink(path: string): void {
    unlinkSync(path);
  },
};

/**
 * Cleanup registry for temporary files (mirrors utils.c cleanup registry).
 */
export class CleanupRegistry {
  private files: Set<string> = new Set();

  register(path: string): void {
    this.files.add(path);
  }

  cancel(path: string): void {
    this.files.delete(path);
  }

  cleanup(fileIo: FileIo): void {
    for (const path of this.files) {
      try {
        fileIo.unlink(path);
      } catch {
        // Ignore errors during cleanup
      }
    }
    this.files.clear();
  }
}

/**
 * Expand the -i suffix wildcard into backup names.
 * Mirrors sed/execute.c get_backup_file_name.
 * 
 * Rule: each '*' in the suffix stands for the original filename.
 * Example: "-i*.bak" on "file.txt" → "file.txt.bak"
 */
export function expandBackupSuffix(suffix: string | undefined, sourcePath: string): string | null {
  if (!suffix) {
    return null; // No backup requested
  }

  // If no wildcards, just append the suffix
  if (!suffix.includes("*")) {
    return sourcePath + suffix;
  }

  // Expand wildcards: each * → sourcePath
  const baseName = basename(sourcePath);
  let expanded = suffix;
  while (expanded.includes("*")) {
    expanded = expanded.replace("*", baseName);
  }

  return sourcePath + expanded;
}

/**
 * Follow symlinks (mirrors utils.c follow_symlink).
 * For now, just return the path (Node.js fs follows symlinks by default).
 */
export function followSymlink(path: string, fileIo: FileIo): string {
  // Node.js fs operations follow symlinks by default
  return path;
}

/**
 * Process multiple input files (mirrors sed/execute.c process_files).
 * 
 * @param files Input file paths (empty array = stdin)
 * @param callback Function to process each line
 * @param fileIo File I/O abstraction
 * @param recordDelimiter Byte used as record separator (default: newline)
 * @returns Exit code: 0 success, 1 error
 */
export function processFiles(
  files: string[],
  callback: (line: Uint8Array, hasTrailingDelim: boolean, isFirstLine: boolean) => void,
  fileIo: FileIo = defaultFileIo,
  recordDelimiter: number = 10, // '\n' by default, 0 for -z
): number {
  let badCount = 0;

  if (files.length === 0) {
    // Read from stdin (fd 0)
    try {
      const { readFileSync } = require("node:fs");
      const stdinData = readFileSync(0);
      const data = new Uint8Array(stdinData);
      processRecordStream(data, callback, fileIo, recordDelimiter);
    } catch {
      // Empty stdin or error
      badCount++;
    }
  } else {
    // Process each file
    for (const file of files) {
      const data = fileIo.readFile(file);
      if (data === null) {
        process.stderr.write(`sed: can't read ${file}: No such file or directory\n`);
        badCount++;
        continue;
      }
      processRecordStream(data, callback, fileIo, recordDelimiter);
    }
  }

  return badCount > 0 ? 1 : 0;
}

/**
 * Process a stream of records (lines) delimited by the record delimiter.
 */
function processRecordStream(
  data: Uint8Array,
  callback: (line: Uint8Array, hasTrailingDelim: boolean, isFirstLine: boolean) => void,
  fileIo: FileIo,
  recordDelimiter: number,
): void {
  let start = 0;
  let isFirstLine = true;

  for (let i = 0; i < data.length; i++) {
    if (data[i] === recordDelimiter) {
      // Record ends here
      const line = data.slice(start, i);
      callback(line, true, isFirstLine);
      start = i + 1;
      isFirstLine = false;
    }
  }

  // Handle final record without trailing delimiter
  if (start < data.length) {
    const line = data.slice(start);
    callback(line, false, isFirstLine);
  }
}