/** The last chat lines the decision model may see while the conversation switch is on. */

import type { ChatHistoryEntry } from "../../../io/chat/conversation/chat-history-store";

export const MAX_CONVERSATION_MESSAGES = 10;
export const MAX_CONVERSATION_CHARS = 500;

export function conversationLines(entries: readonly ChatHistoryEntry[], name: string): string[] {
  return entries.slice(-MAX_CONVERSATION_MESSAGES).map((entry) => {
    const who = entry.role === "user" ? "user" : name;
    const text = Array.from(entry.text).slice(0, MAX_CONVERSATION_CHARS).join("");
    return `${who}: ${text}`;
  });
}

export function createConversationReader(deps: {
  history: { entriesAfterLastBoundary(): ChatHistoryEntry[] };
  name: () => string;
  enabled: () => boolean;
}): () => string[] | undefined {
  return () =>
    deps.enabled()
      ? conversationLines(deps.history.entriesAfterLastBoundary(), deps.name())
      : undefined;
}
