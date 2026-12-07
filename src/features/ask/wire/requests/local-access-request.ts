/** A Local access request: the user's decision on folder or command access, waiting in the window's Ask queue. */

import type {
  LocalAccessRequestResult,
  RequestLocalAccess,
} from "../../../../contract/local-access";
import type { AskQueue } from "./ask-queue";

export type { LocalAccessRequestResult, RequestLocalAccess };

export function createLocalAccessRequest(_deps: {
  asks: Pick<AskQueue, "put" | "remove">;
  /** The character's name, as the card's title shows it. */
  name: () => string;
}): RequestLocalAccess {
  return () => Promise.resolve({ allow: false, note: "__stub__" });
}
