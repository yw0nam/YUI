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
const FENCE_RUN = /^ {0,3}(`+|~+)(.*)$/;
const DELIMITER_CHARS = /^(?! {4})[ |: -]*$/;

const withoutCR = (text: string): string => (text.endsWith("\r") ? text.slice(0, -1) : text);
const indent = (text: string): number => text.match(/^ */)![0].length;

const isTable = (header: string, delimiter: string): boolean =>
  marked.lexer(`${header}\n${delimiter}\n`)[0]?.type === "table";

function fenceRun(text: string): { char: string; length: number; rest: string } | null {
  const match = FENCE_RUN.exec(withoutCR(text));
  return match ? { char: match[1][0], length: match[1].length, rest: match[2] } : null;
}

function fenceOpening(text: string): { char: string; length: number } | null {
  const fence = fenceRun(text);
  return fence && fence.length >= 3 && !(fence.char === "`" && fence.rest.includes("`"))
    ? fence
    : null;
}

function closesFence(text: string, char: string, length: number): boolean {
  const fence = fenceRun(text);
  return !!fence && fence.char === char && fence.length >= length && /^ *$/.test(fence.rest);
}

function couldOpenFence(text: string): boolean {
  const clean = withoutCR(text);
  const fence = fenceRun(clean);
  if (fence === null) return /^ {0,3}$/.test(clean);
  return fence.length >= 3 || clean.length === indent(clean) + fence.length;
}

const couldLeadPipe = (text: string): boolean => /^ {0,3}(?:\||$)/.test(withoutCR(text));
const leadsPipe = (text: string): boolean => /^ {0,3}\|/.test(withoutCR(text));
const couldBeDelimiter = (text: string): boolean => DELIMITER_CHARS.test(withoutCR(text));

function isDelimiter(text: string): boolean {
  const clean = withoutCR(text);
  return couldBeDelimiter(clean) && clean.includes("|") && clean.includes("-");
}

export function createBlockSplitter(): BlockSplitter {
  let state: "start" | "held" | "pass" | "fence" | "table" = "start";
  let fenceChar = "";
  let fenceLength = 0;
  // The current line, held back at a line start or inside a block.
  let line = "";
  // A completed pipe-led line, held one more line to see whether the next is a delimiter row.
  let pendingHeader: { content: string; newline: string } | null = null;
  // The last completed line passed through as speech: the header candidate when none is held.
  let lastSpokenLine: string | null = null;

  function addPart(out: BlockPart[], text: string, spoken: boolean): void {
    if (text === "") return;
    const last = out[out.length - 1];
    if (spoken && last?.spoken) last.text += text;
    else out.push({ text, spoken });
  }

  function addBlock(out: BlockPart[], text: string): void {
    addPart(out, text, false);
    lastSpokenLine = null;
  }

  function addSpeechLine(out: BlockPart[], content: string, newline: string): void {
    addPart(out, `${content}${newline}`, true);
    lastSpokenLine = withoutCR(content).trim() === "" ? null : content;
  }

  function releaseHeader(out: BlockPart[], spoken = true): void {
    if (pendingHeader === null) return;
    const { content, newline } = pendingHeader;
    pendingHeader = null;
    if (spoken) addSpeechLine(out, content, newline);
    else addBlock(out, `${content}${newline}`);
  }

  function finishLine(out: BlockPart[], content: string, newline: string): void {
    const opening = fenceOpening(content);
    if (isDelimiter(content)) {
      const header = pendingHeader?.content ?? lastSpokenLine ?? "";
      if (isTable(withoutCR(header), withoutCR(content))) {
        releaseHeader(out, false);
        addBlock(out, `${content}${newline}`);
        state = "table";
      } else {
        releaseHeader(out);
        addSpeechLine(out, content, newline);
      }
      return;
    }
    if (opening !== null) {
      releaseHeader(out);
      addBlock(out, `${content}${newline}`);
      state = "fence";
      fenceChar = opening.char;
      fenceLength = opening.length;
      return;
    }
    releaseHeader(out);
    if (leadsPipe(content)) pendingHeader = { content, newline };
    else addSpeechLine(out, content, newline);
  }

  return {
    push(text) {
      const out: BlockPart[] = [];
      for (const ch of text) {
        if (state === "fence" || state === "table") {
          if (ch !== "\n") {
            line += ch;
            continue;
          }
          const content = line;
          line = "";
          if (state === "fence") {
            addBlock(out, `${content}\n`);
            if (closesFence(content, fenceChar, fenceLength)) state = "start";
          } else if (withoutCR(content).includes("|")) {
            addBlock(out, `${content}\n`);
          } else {
            state = "start";
            finishLine(out, content, "\n");
          }
          continue;
        }
        if (state === "pass") {
          if (ch !== "\n") {
            line += ch;
            addPart(out, ch, true);
            continue;
          }
          addPart(out, "\n", true);
          lastSpokenLine = withoutCR(line).trim() === "" ? null : line;
          line = "";
          state = "start";
          continue;
        }
        if (ch === "\n") {
          if (state === "held") {
            const content = line;
            line = "";
            state = "start";
            finishLine(out, content, "\n");
          } else {
            releaseHeader(out);
            addPart(out, "\n", true);
            lastSpokenLine = null;
          }
          continue;
        }
        const next = state === "start" ? ch : line + ch;
        if (couldOpenFence(next) || couldLeadPipe(next) || couldBeDelimiter(next)) {
          line = next;
          state = "held";
          if (pendingHeader !== null && !couldBeDelimiter(next)) releaseHeader(out);
          continue;
        }
        line = next;
        releaseHeader(out);
        addPart(out, next, true);
        state = "pass";
      }
      return out;
    },

    flush() {
      const out: BlockPart[] = [];
      if (state === "fence") {
        if (line !== "") addBlock(out, line);
      } else if (state === "table" && line !== "") {
        if (withoutCR(line).includes("|")) addBlock(out, line);
        else finishLine(out, line, "");
      } else if (state === "held") {
        const content = line;
        line = "";
        finishLine(out, content, "");
        releaseHeader(out);
      } else {
        releaseHeader(out);
      }
      state = "start";
      fenceChar = "";
      fenceLength = 0;
      line = "";
      pendingHeader = null;
      lastSpokenLine = null;
      return out;
    },
  };
}
