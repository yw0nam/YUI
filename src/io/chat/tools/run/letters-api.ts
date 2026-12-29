/** yui.letters: the letters a backend writes, lists and closes. */

import type { LettersStore } from "../../../../settings/letters/letters-store";
import type { YuiNamespace } from "./namespace";

export function createLettersApi(_letters: Pick<LettersStore, "write">): YuiNamespace {
  const none = async () => null;
  return { methods: { list: none, write: none, close: none }, declaration: "" };
}
