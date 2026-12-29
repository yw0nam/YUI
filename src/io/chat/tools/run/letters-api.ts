/** yui.letters: the letters a backend writes, lists and closes. */

import type { Letter, LettersStore } from "../../../../settings/letters/letters-store";
import { isPlainObject } from "../../../../settings/persisted-store";
import { oneLine } from "../../one-line";
import { localTime } from "./activity-api";
import type { YuiMethod, YuiNamespace } from "./namespace";

const LETTERS_DECLARATION = `  letters: {
    /** One line per open letter, newest first: id, written time, read time or unread, text; then the number of past letters. */
    list(): Promise<string>;
    /** Writes a letter to the user, or rewrites the open letter id names, which makes it unread. At most 3 open, 800 characters each. */
    write(input: { id?: string; text: string }): Promise<string>;
    /** Moves an open letter to the past letters. */
    close(id: string): Promise<string>;
  };`;

const UNKNOWN = "error: no open letter has this id";

const REFUSALS = {
  full: "error: three letters are open; rewrite or close one",
  unknown: UNKNOWN,
  too_long: "error: text is longer than 800 characters",
  empty: "error: a letter needs text",
  not_saved: "error: the letter could not be saved",
} as const;

function rowOf(letter: Letter): string {
  const read = letter.read_at === null ? "unread" : `read ${localTime(letter.read_at)}`;
  return [letter.id, `written ${localTime(letter.written_at)}`, read, oneLine(letter.text)].join(
    " | ",
  );
}

export function createLettersApi(
  letters: Pick<LettersStore, "open" | "past" | "write" | "close">,
): YuiNamespace {
  const list: YuiMethod = async () =>
    [...letters.open().map(rowOf), `past letters: ${letters.past().length}`].join("\n");

  const write: YuiMethod = async (_signal, input) => {
    const { id, text } = isPlainObject(input) ? (input as { id?: unknown; text?: unknown }) : {};
    if (typeof text !== "string" || (id !== undefined && typeof id !== "string"))
      throw new TypeError("yui.letters.write: takes { id?: string; text: string }");
    const answer = letters.write({ id, text }, Date.now());
    return typeof answer === "string" ? REFUSALS[answer] : `ok: ${answer.id}`;
  };

  const close: YuiMethod = async (_signal, id) => {
    if (typeof id !== "string") throw new TypeError("yui.letters.close: id must be a string");
    const answer = letters.close(id, Date.now());
    if (answer === "ok") return "ok";
    return answer === "unknown" ? UNKNOWN : REFUSALS.not_saved;
  };

  return { methods: { list, write, close }, declaration: LETTERS_DECLARATION };
}
