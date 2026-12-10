/**
 * subst.test.ts — Unit tests for the substitution engine (s/// and y/// commands).
 */

import { describe, it, expect } from "vitest";
import { runSubst, runTranslate } from "../subst.js";
import { createLine } from "../buffer.js";
import type { Subst } from "../script/ast.js";
import { searchRegex } from "../regex/match.js";
import { parseRegex } from "../regex/parse.js";

describe("subst engine", () => {
  describe("s/// command", () => {
    it("should substitute a simple pattern", () => {
      const line = createLine();
      const input = new TextEncoder().encode("hello world");
      line.text.set(input, 0);
      line.length = input.length;

      const sub: Subst = {
        regx: {
          nodes: parseRegex(new TextEncoder().encode("world"), { posixBasic: false }),
          pattern: "world",
          flags: 0,
        },
        replacement: {
          prefix: new TextEncoder().encode("universe"),
          substId: -1,
          type: 0,
          next: null,
        },
        numb: 1,
        outf: null,
        global: false,
        print: 0,
        eval: false,
        maxId: -1,
      };

      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      const replaced = runSubst(sub, line, matchFn);

      expect(replaced).toBe(true);
      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("hello universe");
    });

    it("should not substitute when pattern doesn't match", () => {
      const line = createLine();
      const input = new TextEncoder().encode("hello world");
      line.text.set(input, 0);
      line.length = input.length;

      const sub: Subst = {
        regx: {
          nodes: parseRegex(new TextEncoder().encode("xyz"), { posixBasic: false }),
          pattern: "xyz",
          flags: 0,
        },
        replacement: {
          prefix: new TextEncoder().encode("abc"),
          substId: -1,
          type: 0,
          next: null,
        },
        numb: 1,
        outf: null,
        global: false,
        print: 0,
        eval: false,
        maxId: -1,
      };

      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      const replaced = runSubst(sub, line, matchFn);

      expect(replaced).toBe(false);
      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("hello world");
    });

    it("should substitute globally with g flag", () => {
      const line = createLine();
      const input = new TextEncoder().encode("aaa");
      line.text.set(input, 0);
      line.length = input.length;

      const sub: Subst = {
        regx: {
          nodes: parseRegex(new TextEncoder().encode("a"), { posixBasic: false }),
          pattern: "a",
          flags: 0,
        },
        replacement: {
          prefix: new TextEncoder().encode("b"),
          substId: -1,
          type: 0,
          next: null,
        },
        numb: 1,
        outf: null,
        global: true, // g flag
        print: 0,
        eval: false,
        maxId: -1,
      };

      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      const replaced = runSubst(sub, line, matchFn);

      expect(replaced).toBe(true);
      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("bbb");
    });

    it("should substitute backreference & correctly", () => {
      const line = createLine();
      const input = new TextEncoder().encode("hello");
      line.text.set(input, 0);
      line.length = input.length;

      // s/hello/[&]/ replaces "hello" with "[hello]"
      const sub: Subst = {
        regx: {
          nodes: parseRegex(new TextEncoder().encode("hello"), { posixBasic: false }),
          pattern: "hello",
          flags: 0,
        },
        replacement: {
          prefix: new TextEncoder().encode("["),
          substId: -1,
          type: 0,
          next: {
            prefix: new Uint8Array(0),
            substId: 0, // & (whole match)
            type: 0,
            next: {
              prefix: new TextEncoder().encode("]"),
              substId: -1,
              type: 0,
              next: null,
            },
          },
        },
        numb: 1,
        outf: null,
        global: false,
        print: 0,
        eval: false,
        maxId: 0,
      };

      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      const replaced = runSubst(sub, line, matchFn);

      expect(replaced).toBe(true);
      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("[hello]");
    });

    it("should handle empty replacement (delete)", () => {
      const line = createLine();
      const input = new TextEncoder().encode("hello world");
      line.text.set(input, 0);
      line.length = input.length;

      // s/world// deletes "world"
      const sub: Subst = {
        regx: {
          nodes: parseRegex(new TextEncoder().encode("world"), { posixBasic: false }),
          pattern: "world",
          flags: 0,
        },
        replacement: null, // empty replacement
        numb: 1,
        outf: null,
        global: false,
        print: 0,
        eval: false,
        maxId: -1,
      };

      const matchFn = (input: Uint8Array, from: number) => {
        return searchRegex(sub.regx!.nodes, input, from);
      };

      const replaced = runSubst(sub, line, matchFn);

      expect(replaced).toBe(true);
      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("hello ");
    });
  });

  describe("y/// command", () => {
    it("should translate characters", () => {
      const line = createLine();
      const input = new TextEncoder().encode("abc");
      line.text.set(input, 0);
      line.length = input.length;

      // y/abc/xyz/ translates a→x, b→y, c→z
      // Initialize table with identity mapping, then override a→x, b→y, c→z
      const table = new Uint8Array(256);
      for (let i = 0; i < 256; i++) table[i] = i;
      table[97] = 120; // a → x
      table[98] = 121; // b → y
      table[99] = 122; // c → z

      runTranslate(table, line);

      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("xyz");
    });

    it("should leave unmapped characters unchanged", () => {
      const line = createLine();
      const input = new TextEncoder().encode("abc");
      line.text.set(input, 0);
      line.length = input.length;

      // y/a/x/ translates a→x, leaves others unchanged
      // Initialize table with identity mapping, then override a→x
      const table = new Uint8Array(256);
      for (let i = 0; i < 256; i++) table[i] = i;
      table[97] = 120; // a → x

      runTranslate(table, line);

      expect(new TextDecoder().decode(line.text.subarray(line.active, line.active + line.length))).toBe("xbc");
    });
  });
});