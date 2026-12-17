/**
 * Stateful markdown-link stripper for spoken output_text deltas: `[label](url)` → `label`, with the
 * raw index of each spoken character and the raw span of each removed link, so the caller can cut
 * the display text where the voice cut the spoken one.
 *
 * The bubble renders the link itself; the voice reads only the label. Bare URLs pass through.
 *
 * Hold-back: the trailing run from the last `[` that may still become a link (no `]` yet, a `]`
 * whose next char is unknown, or an unclosed `(`) is buffered in carry until the link closes or
 * is ruled out, so a link split across delta boundaries is stripped as a whole.
 */

/** One removed link's raw span, `[label](url)` whole. */
export interface LinkSpan {
  start: number;
  end: number;
}

export interface StrippedText {
  text: string;
  /** The raw index of each character of `text`, counted from the last reset. */
  raw: number[];
  /** The links this call removed. */
  links: LinkSpan[];
}

interface LinkStripper {
  push(delta: string): StrippedText;
  flush(): StrippedText;
  reset(): void;
}

const LINK = /\[([^\]\n]*)\]\([^)]*\)/g;

// a trailing `[…`, `[…]`, or `[…](…` that the next delta may still complete into a link;
// a label never spans a line, so an unbalanced `[` holds back at most the rest of its line.
const OPEN_TAIL = /\[[^\]\n]*(?:\](?:\([^)]*)?)?$/;

/** Rewrites the links in `input` whose first raw character sits at `base`. */
function strip(input: string, base: number): StrippedText {
  const text: string[] = [];
  const raw: number[] = [];
  const links: LinkSpan[] = [];
  let last = 0;
  for (const match of input.matchAll(LINK)) {
    const at = match.index;
    for (let i = last; i < at; i++) {
      text.push(input[i]);
      raw.push(base + i);
    }
    // The spoken label begins one past the `[`.
    for (let i = 0; i < match[1].length; i++) {
      text.push(match[1][i]);
      raw.push(base + at + 1 + i);
    }
    links.push({ start: base + at, end: base + at + match[0].length });
    last = at + match[0].length;
  }
  for (let i = last; i < input.length; i++) {
    text.push(input[i]);
    raw.push(base + i);
  }
  return { text: text.join(""), raw, links };
}

export function createLinkStripper(): LinkStripper {
  let carry = "";
  // The raw index of carry[0]: characters held back still count in the raw text.
  let carryAt = 0;
  let pushed = 0;

  return {
    push(delta: string): StrippedText {
      pushed += delta.length;
      const input = carry + delta;
      const base = pushed - input.length;
      const tailMatch = OPEN_TAIL.exec(input);
      carry = tailMatch ? tailMatch[0] : "";
      carryAt = pushed - carry.length;

      return strip(tailMatch ? input.slice(0, tailMatch.index) : input, base);
    },

    flush(): StrippedText {
      // carry never holds a complete link — an unfinished `[` is spoken as written.
      const out = strip(carry, carryAt);
      carry = "";
      carryAt = pushed;
      return out;
    },

    reset(): void {
      carry = "";
      carryAt = 0;
      pushed = 0;
    },
  };
}
