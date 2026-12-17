/** Cuts a text stream into sentences on Intl.Segmenter's UAX #29 cuts, merging a cut that runs on. */
/** Known limit: an English abbreviation outside the title list — "p. 55", "Mt. Fuji", a single-letter initial — is still cut. */
/** Known limit: a period followed by a space and a lowercase word does not cut — "Use v2. then restart." is one sentence. */

interface SentenceSegmenter {
  push(text: string): string[];
  flush(): string | null;
  /** The text held back since the last boundary, left in place. */
  peek(): string;
}

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "sentence" });
const TITLES = /(?:^|[\s"'(「『])(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs)\.$/;
const LIST_MARKER = /^\d{1,3}[.)]$/;
const ELLIPSIS_END = /(?:\.{3,}|…+|⋯+)$/;
const OPENERS = "「『（(";
const CLOSERS = "」』）)";
const LETTER = /\p{L}/u;

function depth(text: string): number {
  let d = 0;
  for (const ch of text) {
    if (OPENERS.includes(ch)) d++;
    else if (CLOSERS.includes(ch)) d = Math.max(0, d - 1);
  }
  return d;
}

/** Does this segment run on into the next one? */
function runsOn(segment: string): boolean {
  if (segment.endsWith("\n")) return false;
  const trimmed = segment.trimEnd();
  const spaced = trimmed.length < segment.length;
  if (TITLES.test(trimmed) || LIST_MARKER.test(trimmed.trim())) return true;
  if (ELLIPSIS_END.test(trimmed)) return true;
  if (depth(segment) > 0) return true;
  if (!spaced && CLOSERS.includes(trimmed.at(-1) ?? "")) return true;
  if (!spaced && /\S*:\/\/\S*$/.test(trimmed)) return true;
  return false;
}

/** The raw UAX #29 segments, joined left to right while the accumulated text runs on. */
function segment(text: string): string[] {
  const out: string[] = [];
  let carry = "";
  for (const { segment: part } of SEGMENTER.segment(text)) {
    carry += part;
    if (!runsOn(carry)) {
      out.push(carry);
      carry = "";
    }
  }
  if (carry) out.push(carry);
  return out;
}

export function createSentenceSegmenter(): SentenceSegmenter {
  let buffer = "";

  return {
    push(text) {
      buffer += text;
      const segments = segment(buffer);
      let lastNewline = -1;
      segments.forEach((part, i) => {
        if (part.endsWith("\n")) lastNewline = i;
      });
      let emit = lastNewline + 1;
      for (let i = lastNewline + 1; i < segments.length - 1; i++) {
        if (!LETTER.test(segments.slice(i + 1).join(""))) break;
        emit = i + 1;
      }
      buffer = buffer.slice(segments.slice(0, emit).join("").length);
      return segments
        .slice(0, emit)
        .map((part) => part.trim())
        .filter(Boolean);
    },

    peek() {
      return buffer.trim();
    },

    flush() {
      const rest = buffer.trim();
      buffer = "";
      return rest.length > 0 ? rest : null;
    },
  };
}
