/** Reads the current session's conversation and newest assistant line for the noticing state. */

export interface ChatHistoryEntryLike {
  role: "user" | "assistant";
  text: string;
}

export function createChatHistoryReader(store: {
  entriesAfterLastBoundary(): ChatHistoryEntryLike[];
}) {
  return {
    conversation(): ChatHistoryEntryLike[] {
      return store.entriesAfterLastBoundary().map(({ role, text }) => ({ role, text }));
    },
    lastAssistantLine(): string | undefined {
      const entries = store.entriesAfterLastBoundary();
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i]!;
        if (entry.role === "assistant") return entry.text;
      }
      return undefined;
    },
  };
}
