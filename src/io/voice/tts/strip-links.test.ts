/**
 * strip-links.test.ts — stateful markdown-link stripper for spoken output_text.
 *
 * Scope: rewrites `[label](url)` to `label` so the voice reads the label only, and reports each
 * spoken character's raw index and each removed link's raw span so the caller can cut the display
 * text at the same places. Bare URLs and plain brackets pass through unchanged.
 * Boundary handling: hold back a trailing run that may still become a link.
 */

import { describe, expect, it } from "vitest";
import { createLinkStripper, type StrippedText } from "./strip-links";

/** The spoken text alone, for the cases that pin the rewrite. */
const spoken = (stripped: StrippedText): string => stripped.text;

describe("createLinkStripper — whole-delta links", () => {
  it("keeps the label and drops the URL of a single link", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("Docs: [Example](https://example.com) 확인해봐"))).toBe(
      "Docs: Example 확인해봐",
    );
  });

  it("strips two links in one delta", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("[첫째](https://a.test/1) 그리고 [둘째](https://b.test/2) 야"))).toBe(
      "첫째 그리고 둘째 야",
    );
  });

  it("leaves a bare URL untouched", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("https://example.com 봐"))).toBe("https://example.com 봐");
    expect(spoken(s.flush())).toBe("");
  });

  it("leaves text with no brackets unchanged", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("plain text 123"))).toBe("plain text 123");
  });

  it("returns an empty string unchanged", () => {
    const s = createLinkStripper();
    expect(spoken(s.push(""))).toBe("");
  });
});

describe("createLinkStripper — raw indices and removed spans", () => {
  it("reports the raw index of every character it emits", () => {
    const s = createLinkStripper();
    //                    0         1         2         3
    //                    0123456789012345678901234567890123
    const out = s.push("봐 [Example](https://example.com) 끝");
    expect(out.raw).toEqual([0, 1, 3, 4, 5, 6, 7, 8, 9, 32, 33]);
  });

  it("reports the raw span of the link it removed, `[label](url)` whole", () => {
    const s = createLinkStripper();
    const out = s.push("봐 [Example](https://example.com) 끝");
    expect(out.links).toEqual([{ start: 2, end: 32 }]);
  });

  it("keeps the raw indices of a link held back across pushes", () => {
    const s = createLinkStripper();
    expect(s.push("봐 [Exa").text).toBe("봐 ");
    expect(s.push("mple](https://exa").text).toBe("");
    const out = s.push("mple.com/a) 끝");

    expect(out.text).toBe("Example 끝");
    expect(out.raw).toEqual([3, 4, 5, 6, 7, 8, 9, 34, 35]);
    expect(out.links).toEqual([{ start: 2, end: 34 }]);
  });

  it("maps a bracket run released by flush to the raw indices it was pushed at", () => {
    const s = createLinkStripper();
    s.push("[abc");
    const out = s.flush();

    expect(out.text).toBe("[abc");
    expect(out.raw).toEqual([0, 1, 2, 3]);
  });

  it("counts the raw text from zero again after reset", () => {
    const s = createLinkStripper();
    s.push("abc");
    s.reset();
    const out = s.push("x");

    expect(out.raw).toEqual([0]);
  });
});

describe("createLinkStripper — boundary hold-back across deltas", () => {
  it("strips a link split across three deltas as a whole", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("봐 [Exa"))).toBe("봐 ");
    expect(spoken(s.push("mple](https://exa"))).toBe("");
    expect(spoken(s.push("mple.com/a) 끝"))).toBe("Example 끝");
    expect(spoken(s.flush())).toBe("");
  });

  it("releases a bracket run as written once the next delta rules out a link", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("[b]"))).toBe("");
    expect(spoken(s.push(" x"))).toBe("[b] x");
  });

  it("holds a trailing open bracket that follows a completed link", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("[a](b) [c"))).toBe("a ");
    expect(spoken(s.flush())).toBe("[c");
  });

  it("releases an unbalanced bracket at the end of its line instead of holding the next line", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("[abc\n다음 줄"))).toBe("[abc\n다음 줄");
    expect(spoken(s.flush())).toBe("");
  });
});

describe("createLinkStripper — flush()", () => {
  it("flush with no carry returns an empty string", () => {
    const s = createLinkStripper();
    s.push("hello");
    expect(spoken(s.flush())).toBe("");
  });

  it("flush releases an unfinished bracket run as written and clears the carry", () => {
    const s = createLinkStripper();
    expect(spoken(s.push("[abc"))).toBe("");
    expect(spoken(s.flush())).toBe("[abc");
    expect(spoken(s.push("z"))).toBe("z");
  });
});

describe("createLinkStripper — reset()", () => {
  it("reset drops the carry so the next push starts fresh", () => {
    const s = createLinkStripper();
    s.push("[abc");
    s.reset();
    expect(spoken(s.push("z"))).toBe("z");
  });

  it("reset on an empty carry is a no-op", () => {
    const s = createLinkStripper();
    s.reset();
    expect(spoken(s.push("hello"))).toBe("hello");
  });
});
