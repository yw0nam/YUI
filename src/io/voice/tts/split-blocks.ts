/**
 * Splits streamed speech text into spoken text and block lines (fenced code blocks, tables) that stay out of the voice.
 * Known limit: a table whose header row has no leading `|` has its header spoken.
 * Known limit: a fence or a table inside a list item or a blockquote is spoken.
 * Known limit: a line with no `|` directly after a table row is spoken although the bubble draws it as a row.
 */

export interface BlockPart {
  text: string;
  spoken: boolean;
}

export interface BlockSplitter {
  push(text: string): BlockPart[];
  flush(): BlockPart[];
}

function leadingSpaces(text: string): number {
  let n = 0;
  while (n < text.length && text[n] === " ") n++;
  return n;
}

/** The fence an opening line names, or null when it does not open one. */
function fenceOpening(text: string): { char: string; length: number } | null {
  const spaces = leadingSpaces(text);
  if (spaces > 3) return null;
  const rest = text.slice(spaces);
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
  const spaces = leadingSpaces(text);
  if (spaces > 3) return false;
  const rest = text.slice(spaces);
  if (rest === "") return true;
  const char = rest[0];
  if (char !== "`" && char !== "~") return false;
  let length = 0;
  while (length < rest.length && rest[length] === char) length++;
  return length >= 3 || length === rest.length;
}

function closesFence(text: string, char: string, length: number): boolean {
  const spaces = leadingSpaces(text);
  if (spaces > 3) return false;
  const rest = text.slice(spaces);
  let run = 0;
  while (run < rest.length && rest[run] === char) run++;
  if (run < length) return false;
  for (let i = run; i < rest.length; i++) if (rest[i] !== " ") return false;
  return true;
}

/** True while the line could still become a pipe-led row. */
function couldLeadPipe(text: string): boolean {
  const spaces = leadingSpaces(text);
  if (spaces > 3) return false;
  return spaces === text.length || text[spaces] === "|";
}

function leadsPipe(text: string): boolean {
  const spaces = leadingSpaces(text);
  return spaces <= 3 && text[spaces] === "|";
}

/** True while the line could still become a table delimiter row. */
function couldBeDelimiter(text: string): boolean {
  const spaces = leadingSpaces(text);
  if (spaces > 3) return false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "|" && ch !== "-" && ch !== ":" && ch !== " ") return false;
  }
  return true;
}

function isDelimiter(text: string): boolean {
  return couldBeDelimiter(text) && text.includes("|") && text.includes("-");
}

export function createBlockSplitter(): BlockSplitter {
  let mode: "none" | "fence" | "table" = "none";
  let fenceChar = "";
  let fenceLength = 0;
  // The current line held back at a line start or inside a block.
  let line = "";
  let holding = false;
  let atLineStart = true;
  // A completed pipe-led line, held one more line to see whether the next is a delimiter row.
  let pendingHeader: string | null = null;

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

  function finishLine(out: BlockPart[], content: string, newline: string): void {
    const opening = fenceOpening(content);
    if (isDelimiter(content)) {
      if (pendingHeader !== null) {
        addPart(out, pendingHeader, false);
        pendingHeader = null;
      }
      addPart(out, content + newline, false);
      mode = "table";
      return;
    }
    if (opening !== null) {
      if (pendingHeader !== null) {
        addPart(out, pendingHeader, true);
        pendingHeader = null;
      }
      addPart(out, content + newline, false);
      mode = "fence";
      fenceChar = opening.char;
      fenceLength = opening.length;
      return;
    }
    if (leadsPipe(content)) {
      if (pendingHeader !== null) addPart(out, pendingHeader, true);
      pendingHeader = content + newline;
      return;
    }
    if (pendingHeader !== null) {
      addPart(out, pendingHeader, true);
      pendingHeader = null;
    }
    addPart(out, content + newline, true);
  }

  function couldHold(text: string): boolean {
    return couldOpenFence(text) || couldLeadPipe(text) || couldBeDelimiter(text);
  }

  function stepNone(out: BlockPart[], ch: string): void {
    if (!holding) {
      if (!atLineStart) {
        addPart(out, ch, true);
        if (ch === "\n") atLineStart = true;
        return;
      }
      atLineStart = false;
      if (ch === "\n") {
        if (pendingHeader !== null) {
          addPart(out, pendingHeader, true);
          pendingHeader = null;
        }
        addPart(out, "\n", true);
        atLineStart = true;
        return;
      }
      if (!couldHold(ch)) {
        if (pendingHeader !== null) {
          addPart(out, pendingHeader, true);
          pendingHeader = null;
        }
        addPart(out, ch, true);
        return;
      }
      holding = true;
      line = ch;
      if (pendingHeader !== null && !couldBeDelimiter(line)) {
        addPart(out, pendingHeader, true);
        pendingHeader = null;
      }
      return;
    }
    if (ch === "\n") {
      const content = line;
      line = "";
      holding = false;
      atLineStart = true;
      finishLine(out, content, "\n");
      return;
    }
    const next = line + ch;
    if (couldHold(next)) {
      line = next;
      if (pendingHeader !== null && !couldBeDelimiter(next)) {
        addPart(out, pendingHeader, true);
        pendingHeader = null;
      }
      return;
    }
    holding = false;
    if (pendingHeader !== null) {
      addPart(out, pendingHeader, true);
      pendingHeader = null;
    }
    addPart(out, line + ch, true);
  }

  function reset(): void {
    mode = "none";
    fenceChar = "";
    fenceLength = 0;
    line = "";
    holding = false;
    atLineStart = true;
    pendingHeader = null;
  }

  return {
    push(text) {
      const out: BlockPart[] = [];
      for (const ch of text) {
        if (mode === "fence") {
          if (ch === "\n") {
            const content = line;
            line = "";
            addPart(out, `${content}\n`, false);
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
            if (content.includes("|")) addPart(out, `${content}\n`, false);
            else {
              addPart(out, `${content}\n`, true);
              mode = "none";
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
        if (line !== "") addPart(out, line, false);
      } else if (mode === "table") {
        if (line !== "") addPart(out, line, !line.includes("|"));
      } else if (holding) {
        const content = line;
        line = "";
        holding = false;
        if (isDelimiter(content)) {
          if (pendingHeader !== null) {
            addPart(out, pendingHeader, false);
            pendingHeader = null;
          }
          addPart(out, content, false);
        } else if (fenceOpening(content) !== null) {
          if (pendingHeader !== null) {
            addPart(out, pendingHeader, true);
            pendingHeader = null;
          }
          addPart(out, content, false);
        } else {
          if (pendingHeader !== null) {
            addPart(out, pendingHeader, true);
            pendingHeader = null;
          }
          addPart(out, content, true);
        }
      } else if (pendingHeader !== null) {
        addPart(out, pendingHeader, true);
        pendingHeader = null;
      }
      reset();
      return out;
    },
  };
}
