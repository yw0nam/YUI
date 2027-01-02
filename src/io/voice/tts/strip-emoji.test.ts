/**
 * strip-emoji.test.ts — stateful emoji stripper for spoken output_text.
 *
 * Scope: removes Extended_Pictographic + emoji modifier codepoints (ZWJ, VS16,
 * skin-tone, regional indicators, keycap). Preserves all other text.
 * Boundary handling: hold back trailing emoji-class runs across delta boundaries.
 */

import { describe, expect, it } from "vitest";
import { createEmojiStripper } from "./strip-emoji";

describe("createEmojiStripper — basic removal", () => {
  it.each([
    ["removes a single trailing emoji from a Korean phrase", "잘 왔어 ✨", "잘 왔어 "],
    ["removes a mid-string emoji", "hello 😠 world", "hello  world"],
    ["removes a leading emoji", "💤 내일 봐", " 내일 봐"],
    ["returns the string unchanged when there are no emoji", "plain text 123", "plain text 123"],
    ["returns an empty string unchanged (no crash, no whitespace added)", "", ""],
  ])("%s", (_name, input, expected) => {
    const s = createEmojiStripper();
    expect(s.push(input)).toBe(expected);
  });
});

describe("createEmojiStripper — preserved characters", () => {
  // U+2026 ellipsis, U+2014 em dash, U+2018/U+2019 smart single, U+201C/U+201D smart double
  const punctuation = "…—‘’“”";
  it.each([
    ["preserves Korean characters", "안녕하세요", "안녕하세요"],
    ["preserves Latin text", "Hello World", "Hello World"],
    [
      "preserves ordinary punctuation including ellipsis, em dash, smart quotes",
      punctuation,
      punctuation,
    ],
    ["preserves math and currency symbols", "$100 + €50 = ¥15000", "$100 + €50 = ¥15000"],
    ["preserves digits and whitespace", "  42  ", "  42  "],
  ])("%s", (_name, input, expected) => {
    const s = createEmojiStripper();
    expect(s.push(input)).toBe(expected);
  });
});

describe("createEmojiStripper — complex emoji sequences removed", () => {
  it.each([
    // ZWJ sequence: man ZWJ woman ZWJ girl — all should be stripped
    ["removes a ZWJ family sequence (👨‍👩‍👧)", "family: 👨‍👩‍👧", "family: "],
    // U+2764 + U+FE0F = red heart emoji variant
    ["removes VS16 variation selector (text → emoji)", "love❤️", "love"],
    ["removes skin-tone modified emoji (👋🏽)", "wave 👋🏽", "wave "],
    // 🇰🇷 = U+1F1F0 U+1F1F7 (regional indicator K + R)
    ["removes regional indicator flag sequence (🇰🇷)", "flag 🇰🇷", "flag "],
    // # + VS16 + combining enclosing keycap U+20E3: modifiers removed, base kept
    [
      "removes keycap modifiers (VS16, U+20E3) but preserves the ASCII base (#️⃣ → #)",
      "key #️⃣ pressed",
      "key # pressed",
    ],
  ])("%s", (_name, input, expected) => {
    const s = createEmojiStripper();
    expect(s.push(input)).toBe(expected);
  });

  it("removes keycap modifiers but preserves digit base (1️⃣ → 1)", () => {
    const s = createEmojiStripper();
    expect(s.push("1️⃣ 먼저")).toBe("1 먼저");
    expect(s.flush()).toBe("");
  });
});

describe("createEmojiStripper — boundary hold-back across deltas", () => {
  it("holds back a trailing emoji and releases it as removed on the next push", () => {
    const s = createEmojiStripper();
    // trailing 👨 may be start of a ZWJ sequence in the next delta
    const first = s.push("hello 👨");
    // emoji is held in carry — not yet emitted
    expect(first).toBe("hello ");
    // next delta is just text, so the held-back emoji is confirmed removable
    const second = s.push(" world");
    expect(second).toBe(" world");
  });

  it("handles ZWJ split across two deltas without leaking the head codepoint", () => {
    const s = createEmojiStripper();
    // split 👨‍👩 across deltas: first delta ends with 👨, second starts with ZWJ+👩
    const first = s.push("hi 👨");
    expect(first).toBe("hi ");
    const second = s.push("‍👩 bye");
    // the ZWJ+👩 continuation merges with the held 👨 → whole sequence stripped
    expect(second).toBe(" bye");
  });

  it("hold-back does not persist across independent push calls with non-emoji between", () => {
    const s = createEmojiStripper();
    s.push("start 🎉");
    const second = s.push("next text");
    expect(second).toBe("next text");
  });

  it("keycap at end of delta preserves base digit and produces no leftover combining marks", () => {
    const s = createEmojiStripper();
    // 3️⃣ at the very end: combining marks held in carry, base digit emitted immediately
    const first = s.push("정답은 3️⃣");
    const flushed = s.flush();
    expect(first + flushed).toBe("정답은 3");
  });

  it("keycap split across deltas produces same digit-preserved result as whole-delta", () => {
    const s = createEmojiStripper();
    // base digit arrives in first delta, combining marks in second
    const a = s.push("정답은 3");
    const b = s.push("️⃣");
    const flushed = s.flush();
    expect(a + b + flushed).toBe("정답은 3");
  });
});

describe("createEmojiStripper — flush()", () => {
  it("flush with no carry returns empty string", () => {
    const s = createEmojiStripper();
    s.push("hello");
    expect(s.flush()).toBe("");
  });

  it("flush discards the carry and returns empty string (carry is all emoji)", () => {
    const s = createEmojiStripper();
    s.push("hello ✨");
    // ✨ is trailing emoji-class → in carry; flush discards it
    expect(s.flush()).toBe("");
  });

  it("after flush, the carry is cleared so the next push starts fresh", () => {
    const s = createEmojiStripper();
    s.push("hello ✨");
    s.flush();
    const result = s.push("new text");
    expect(result).toBe("new text");
  });
});
