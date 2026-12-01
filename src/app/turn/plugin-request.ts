/** A Plugin request: the user's Allow for an agent to add, update or remove a plugin, shown in the Ask slot. */

import type { RequestPlugin } from "../../io/chat/tools/plugins/plugin-request-frame";
import type { AskQueue } from "./ask-queue";

export function createPluginRequest(_deps: {
  asks: Pick<AskQueue, "put" | "remove">;
  name: () => string;
}): RequestPlugin {
  return () => new Promise(() => {});
}
