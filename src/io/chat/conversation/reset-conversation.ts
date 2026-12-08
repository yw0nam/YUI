/** Start fresh — the one path the History page and the Character menu reset the conversation by. */

import type { Logger } from "../../../logger";
import type { createChatHistoryStore } from "./chat-history-store";
import type { createSessionDiagnosticsStore } from "./session-diagnostics";
import type { createSessionStore } from "./session-store";

/**
 * Closes the running conversation: the id pointer and diagnostics reset, the transcript keeps
 * its turns behind a session boundary so the History page can still read them.
 */
export async function resetConversation(deps: {
  transcript: Pick<ReturnType<typeof createChatHistoryStore>, "startNewSession">;
  sessionStore?: Pick<ReturnType<typeof createSessionStore>, "clear">;
  sessionDiagnostics?: Pick<ReturnType<typeof createSessionDiagnosticsStore>, "clear">;
  /** Stops the in-flight turn the way the stop button does, before the reset frame goes out. */
  stopTurn?: () => void;
  /** Clears this preset's folder access before the new session is announced. */
  clearLocalAccess?: () => Promise<void> | void;
  /** Tells the preset's other windows, and this window's greeting, that a new session opened. */
  announceSessionReset?: () => void;
  /** Given on push, which keeps the conversation on the backend: it ends only when the frame lands. */
  push?: { sendReset(): boolean };
  log: Logger;
}): Promise<void> {
  deps.stopTurn?.();
  deps.sessionStore?.clear();
  deps.sessionDiagnostics?.clear();
  deps.transcript.startNewSession();
  if (deps.clearLocalAccess) {
    try {
      await deps.clearLocalAccess();
    } catch (err) {
      deps.log.warn("local_access_clear_failed", { error: String(err) });
    }
  }
  deps.announceSessionReset?.();
  deps.push?.sendReset();
  deps.log.info("session_reset");
}
