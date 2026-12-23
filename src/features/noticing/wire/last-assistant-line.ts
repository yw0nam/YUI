/** Reads the newest assistant line of the current session for the noticing state. */

export function lastAssistantLine(store: {
  entriesAfterLastBoundary(): readonly { role: "user" | "assistant"; text: string }[];
}): string | undefined {
  const entries = store.entriesAfterLastBoundary();
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.role === "assistant") return entry.text;
  }
  return undefined;
}
