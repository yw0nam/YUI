/** Copy prompt's write for a socket agent: push on the agent's address, with the stored key where it already serves that connection, else a new one. */

import type { QuickStartDeps } from "../quick-start/quick-start";

const KEY_BYTES = 24;

function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What a write changed: nothing, the key on the address in use, or the address. */
export type SocketChange = "none" | "key" | "address";

/** Returns the key the prompt carries, and what the write changed. */
export function writeSocketConnection(
  deps: Pick<QuickStartDeps, "endpointsSettings" | "chatKeySettings">,
  url: string,
  urlInUse: string,
): { key: string; change: SocketChange } {
  const stored = deps.endpointsSettings.get();
  const storedKey = deps.chatKeySettings.get().apiKey;
  const reuse = stored.chat_api === "push" && stored.chat_base_url === url && storedKey !== "";
  const key = reuse ? storedKey : newKey();
  deps.endpointsSettings.set({ chat_api: "push", chat_base_url: url });
  if (!reuse) deps.chatKeySettings.setApiKey(key);
  return { key, change: reuse ? "none" : urlInUse === url ? "key" : "address" };
}
