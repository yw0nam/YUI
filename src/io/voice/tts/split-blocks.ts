/**
 * Splits streamed speech text into spoken text and block lines (fenced code blocks, tables) that stay out of the voice.
 * Known limit: a table whose header row has no leading `|` has its header spoken.
 * Known limit: a fence or a table inside a list item or a blockquote is spoken.
 * Known limit: a line with no `|` directly after a table row is spoken although the bubble draws it as a row.
 * Known limit: a fence that does not start its line opens no block, so the next fence that starts a line does.
 */

import { Marked } from "marked";

export interface BlockPart {
  text: string;
  spoken: boolean;
}

export interface BlockSplitter {
  push(text: string): BlockPart[];
  flush(): BlockPart[];
}

const marked = new Marked();

function withoutCR(text: string): string {
  return text.endsWith("\r") ? text.slice(0, -1) : text;
}

function isTable(header: string, delimiter: string): boolean {
  return marked.lexer(`${header}\n${delimiter}\n`)[0]?.type === "table";
}

function leadingSpaces(text: string): number {
  let n = 0;
  while (n < text.length && text[n] === " ") n++;
  return n;
}

/** The fence an opening line names, or null when it does not open one. */
function fenceOpening(text: string): { char: string; length: number } | null {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  if (spaces > 3) return null;
  const rest = clean.slice(spaces);
  const char = rest[0];
  if (char !== "`" && char !== "~") return null;
  let length = 0;
  while (length < rest.length && rest[length] === char) length++;
  if (length < 3) return null;
  const info = rest.slice(length);
  if (char === "`" && info.includes("`")) return null;
  return { char, length };
}

/** True while the line could still become a fence opener once it ends. */
function couldOpenFence(text: string): boolean {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  if (spaces > 3) return false;
  const rest = clean.slice(spaces);
  if (rest === "") return true;
  const char = rest[0];
  if (char !== "`" && char !== "~") return false;
  let length = 0;
  while (length < rest.length && rest[length] === char) length++;
  return length >= 3 || length === rest.length;
}

function closesFence(text: string, char: string, length: number): boolean {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  if (spaces > 3) return false;
  const rest = clean.slice(spaces);
  let run = 0;
  while (run < rest.length && rest[run] === char) run++;
  if (run < length) return false;
  for (let i = run; i < rest.length; i++) if (rest[i] !== " ") return false;
  return true;
}

/** True while the line could still become a pipe-led row. */
function couldLeadPipe(text: string): boolean {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  if (spaces > 3) return false;
  return spaces === clean.length || clean[spaces] === "|";
}

function leadsPipe(text: string): boolean {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  return spaces <= 3 && clean[spaces] === "|";
}

/** True while the line could still become a table delimiter row. */
function couldBeDelimiter(text: string): boolean {
  const clean = withoutCR(text);
  const spaces = leadingSpaces(clean);
  if (spaces > 3) return false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch !== "|" && ch !== "-" && ch !== ":" && ch !== " ") return false;
  }
  return true;
}

function isDelimiter(text: string): boolean {
  const clean = withoutCR(text);
  return couldBeDelimiter(clean) && clean.includes("|") && clean.includes("-");
}

export function createBlockSplitter(): BlockSplitter {
  let mode: "none" | "fence" | "table" = "none";
  let fenceChar = "";
  let fenceLength = 0;
  // The current line, held back at a line start or inside a block.
  let line = "";
  let holding = false;
  let atLineStart = true;
  // A completed pipe-led line, held one more line to see whether the next is a delimiter row.
  let pendingHeader: { content: string; newline: string } | null = null;
  // The last completed line passed through as speech: the header candidate when none is held.
  let lastSpokenLine: string | null = null;

  function addPart(out: BlockPart[], text: string, spoken: boolean): void {
    if (text === "") return;
    if (spoken) {
      const last = out[out.length - 1];
      if (last?.spoken) {
        last.text += text;
        return;
      }
    }
    out.push({ text, spoken });
  }

  function addBlock(out: BlockPart[], text: string): void {
    addPart(out, text, false);
    lastSpokenLine = null;
  }

  function noteSpokenLine(content: string): void {
    lastSpokenLine = withoutCR(content).trim() === "" ? null : content;
  }

  function releaseHeader(out: BlockPart[], spoken: boolean): void {
    if (pendingHeader === null) return;
    const { content, newline } = pendingHeader;
    pendingHeader = null;
    if (spoken) {
      addPart(out, `${content}${newline}`, true);
      noteSpokenLine(content);
    } else {
      addBlock(out, `${content}${newline}`);
    }
  }

  function finishLine(out: BlockPart[], content: string, newline: string): void {
    const opening = fenceOpening(content);
    if (isDelimiter(content)) {
      const header =
        pendingHeader !== null ? withoutCR(pendingHeader.content) : withoutCR(lastSpokenLine ?? "");
      if (isTable(header, withoutCR(content))) {
        releaseHeader(out, false);
        addBlock(out, `${content}${newline}`);
        mode = "table";
      } else {
        releaseHeader(out, true);
        addPart(out, `${content}${newline}`, true);
        noteSpokenLine(content);
      }
      return;
    }
    if (opening !== null) {
      releaseHeader(out, true);
      addBlock(out, `${content}${newline}`);
      mode = "fence";
      fenceChar = opening.char;
      fenceLength = opening.length;
      return;
    }
    if (leadsPipe(content)) {
      releaseHeader(out, true);
      pendingHeader = { content, newline };
      return;
    }
    releaseHeader(out, true);
    addPart(out, `${content}${newline}`, true);
    noteSpokenLine(content);
  }

  function couldHold(text: string): boolean {
    return couldOpenFence(text) || couldLeadPipe(text) || couldBeDelimiter(text);
  }

  function stepNone(out: BlockPart[], ch: string): void {
    if (ch === "\n") {
      const content = line;
      line = "";
      atLineStart = true;
      if (holding) {
        holding = false;
        finishLine(out, content, "\n");
      } else {
        releaseHeader(out, true);
        addPart(out, "\n", true);
        noteSpokenLine(content);
      }
      return;
    }
    if (atLineStart) {
      atLineStart = false;
      line = ch;
      if (!couldHold(ch)) {
        releaseHeader(out, true);
        addPart(out, ch, true);
        return;
      }
      holding = true;
      if (pendingHeader !== null && !couldBeDelimiter(line)) {
        releaseHeader(out, true);
      }
      return;
    }
    if (!holding) {
      line += ch;
      addPart(out, ch, true);
      return;
    }
    const next = line + ch;
    if (couldHold(next)) {
      line = next;
      if (pendingHeader !== null && !couldBeDelimiter(next)) {
        releaseHeader(out, true);
      }
      return;
    }
    holding = false;
    line = next;
    releaseHeader(out, true);
    addPart(out, next, true);
  }

  function reset(): void {
    mode = "none";
    fenceChar = "";
    fenceLength = 0;
    line = "";
    holding = false;
    atLineStart = true;
    pendingHeader = null;
    lastSpokenLine = null;
  }

  return {
    push(text) {
      const out: BlockPart[] = [];
      for (const ch of text) {
        if (mode === "fence") {
          if (ch === "\n") {
            const content = line;
            line = "";
            addBlock(out, `${content}\n`);
            if (closesFence(content, fenceChar, fenceLength)) mode = "none";
          } else {
            line += ch;
          }
          continue;
        }
        if (mode === "table") {
          if (ch === "\n") {
            const content = line;
            line = "";
            if (withoutCR(content).includes("|")) {
              addBlock(out, `${content}\n`);
            } else {
              mode = "none";
              finishLine(out, content, "\n");
            }
          } else {
            line += ch;
          }
          continue;
        }
        stepNone(out, ch);
      }
      return out;
    },

    flush() {
      const out: BlockPart[] = [];
      if (mode === "fence") {
        if (line !== "") addBlock(out, line);
      } else if (mode === "table") {
        if (line !== "") {
          const content = line;
          line = "";
          if (withoutCR(content).includes("|")) {
            addBlock(out, content);
          } else {
            mode = "none";
            finishLine(out, content, "");
          }
        }
      } else if (holding) {
        const content = line;
        line = "";
        holding = false;
        finishLine(out, content, "");
        releaseHeader(out, true);
      } else {
        releaseHeader(out, true);
      }
      reset();
      return out;
    },
  };
}
