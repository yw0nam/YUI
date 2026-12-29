/** Constructs the shared io/chat conversation stores each window owns and disposes. */
import {
  createChatHistoryStore,
  localStorageChatHistoryStorage,
} from "../../io/chat/conversation/chat-history-store";
import {
  createContextHistory,
  localStorageContextHistory,
} from "../../io/chat/conversation/context-history";
import {
  createOverheardStore,
  localStorageOverheard,
} from "../../io/chat/conversation/overheard/overheard-store";
import {
  createSessionDiagnosticsStore,
  localStorageSessionDiagnosticsStorage,
} from "../../io/chat/conversation/session-diagnostics";
import {
  createSignalHistoryStore,
  localStorageSignalHistoryStorage,
} from "../../io/chat/conversation/signal-history-store";
import { createLettersStore, localStorageLetters } from "../../settings/letters/letters-store";
import { createMoodStore, localStorageMood } from "../../settings/mood/mood-store";
import {
  createRelationsStore,
  localStorageRelations,
} from "../../settings/relations/relations-store";
import { createTogetherStore, localStorageTogether } from "../../settings/together/together-store";

/** The io/chat conversation stores every window constructs, syncs, and disposes as one bag. */
export function createConversationStores() {
  const contextHistory = createContextHistory({
    storage: localStorageContextHistory(),
  });
  // Usage diagnostics for the context readout, synced cross-window.
  const sessionDiagnostics = createSessionDiagnosticsStore(localStorageSessionDiagnosticsStorage());
  // Unified conversation transcript — every turn appends to it, and the chat transport sends from it.
  // "Start new conversation" writes a session boundary instead of erasing it.
  const chatHistoryStore = createChatHistoryStore({ storage: localStorageChatHistoryStorage() });
  // Per-turn signal records, kept per preset beside the transcript so History folds them into its sessions.
  const signalHistoryStore = createSignalHistoryStore({
    storage: localStorageSignalHistoryStorage(),
  });
  // Per other preset, how far this window has heard its transcript.
  const overheardStore = createOverheardStore({ storage: localStorageOverheard() });
  // This preset's relation toward the user and each other preset.
  const relationsStore = createRelationsStore({ storage: localStorageRelations() });
  // This preset's lasting Mood and the day it first met the user.
  const moodStore = createMoodStore({ storage: localStorageMood() });
  const togetherStore = createTogetherStore({ storage: localStorageTogether() });

  // This preset's letters to the user.
  const lettersStore = createLettersStore({ storage: localStorageLetters() });

  return {
    contextHistory,
    sessionDiagnostics,
    chatHistoryStore,
    signalHistoryStore,
    overheardStore,
    relationsStore,
    moodStore,
    togetherStore,
    lettersStore,
  };
}

export type ConversationStores = ReturnType<typeof createConversationStores>;

/**
 * Every store reloads on a remote change; the transcript, the signal history, the relations, the Mood,
 * the first meeting and the letters broadcast their own edits, so the settings window's General tab
 * updates as turns land in the pet window, a relation set in the settings window reaches the pet window,
 * and the pet window's letters reach the Letters window.
 */
export function conversationSyncStores(bag: ConversationStores): {
  extraReload: ConversationStores[keyof ConversationStores][];
  extraBroadcast: (
    | ConversationStores["chatHistoryStore"]
    | ConversationStores["signalHistoryStore"]
    | ConversationStores["relationsStore"]
    | ConversationStores["moodStore"]
    | ConversationStores["togetherStore"]
    | ConversationStores["lettersStore"]
  )[];
} {
  return {
    extraReload: Object.values(bag),
    extraBroadcast: [
      bag.chatHistoryStore,
      bag.signalHistoryStore,
      bag.relationsStore,
      bag.moodStore,
      bag.togetherStore,
      bag.lettersStore,
    ],
  };
}
