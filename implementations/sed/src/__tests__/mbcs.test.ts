import { describe, expect, it } from "vitest";
import { initializeMbcs, isMbChar } from "../mbcs.js";

const byte = (...vals: number[]) => Uint8Array.from(vals);

describe("initializeMbcs (mbcs.initialize-mbcs)", () => {
  it("defaults to byte mode when no UTF-8 locale is set", () => {
    initializeMbcs({});
    // C locale: mb_cur_max = 1, is_utf8 = false
    expect(isMbChar(byte(0x61), 0)).toBe(false);
  });

  it("detects UTF-8 from LC_ALL / LC_CTYPE / LANG", () => {
    for (const env of [
      { LC_ALL: "en_US.UTF-8" },
      { LC_CTYPE: "C.UTF-8" },
      { LANG: "en_US.utf8" },
    ]) {
      initializeMbcs(env);
      // UTF-8 mode: multibyte lead byte classifies as part of a sequence
      expect(isMbChar(byte(0xe4, 0xb8, 0xad), 0)).toBe(true);
      expect(isMbChar(byte(0x61), 0)).toBe(false);
    }
  });
});

describe("isMbChar byte mode (mbcs.is-mb-char, C locale)", () => {
  it("valid single ASCII byte → false", () => {
    initializeMbcs({});
    expect(isMbChar(byte(0x61), 0)).toBe(false);
  });

  it("NUL → true (code-faithful: mbrtowc case 0 returns 1 despite the doc)", () => {
    initializeMbcs({});
    expect(isMbChar(byte(0x00), 0)).toBe(true);
  });

  it("high bytes are invalid single bytes in C locale → false", () => {
    initializeMbcs({});
    expect(isMbChar(byte(0x80), 0)).toBe(false);
    expect(isMbChar(byte(0xff), 0)).toBe(false);
  });
});

describe("isMbChar UTF-8 mode (mbcs.is-mb-char)", () => {
  const zhong = byte(0xe4, 0xb8, 0xad); // 中

  it("every byte of a complete multibyte sequence → true", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    expect(isMbChar(zhong, 0)).toBe(true);
    expect(isMbChar(zhong, 1)).toBe(true);
    expect(isMbChar(zhong, 2)).toBe(true);
  });

  it("incomplete but valid prefix at end of buffer → true", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    const trunc = zhong.subarray(0, 2); // E4 B8
    expect(isMbChar(trunc, 0)).toBe(true);
    expect(isMbChar(trunc, 1)).toBe(true);
  });

  it("ASCII single byte → false", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    expect(isMbChar(byte(0x61), 0)).toBe(false);
  });

  it("invalid bytes → false", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    expect(isMbChar(byte(0xff), 0)).toBe(false); // never a UTF-8 lead
    expect(isMbChar(byte(0xe4, 0x28, 0xad), 0)).toBe(false); // second byte not a continuation
  });

  it("incomplete but valid lead at end of buffer → true (design: 'incomplete yet valid sequence')", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    expect(isMbChar(byte(0xc3), 0)).toBe(true); // C3 alone: valid 2-byte prefix truncated at end
    expect(isMbChar(byte(0xe4, 0xb8), 0)).toBe(true);
  });

  it("extra continuation bytes beyond the sequence are not part of it", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    const buf = byte(0xe4, 0xb8, 0xad, 0xb8); // 中 + stray continuation byte
    expect(isMbChar(buf, 0)).toBe(true);
    expect(isMbChar(buf, 3)).toBe(false);
  });

  it("ASCII inside a mixed buffer still classifies independently", () => {
    initializeMbcs({ LC_ALL: "C.UTF-8" });
    const mixed = new TextEncoder().encode("中文a");
    expect(isMbChar(mixed, 0)).toBe(true);
    expect(isMbChar(mixed, 3)).toBe(true); // 文 = E6 96 87
    expect(isMbChar(mixed, 6)).toBe(false); // 'a'
  });
});