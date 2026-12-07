/** Start fresh — the one path the History page and the Character menu reset the conversation by. */

import type { Logger } from "../../../logger";
import type { createChatHistoryStore } from "./chat-history-store";
import type { createSessionDiagnosticsStore } from "./session-diagnostics";
import type { createSessionStore } from "./session-store";

/**
 * Closes the running conversation: the id pointer and diagnostics reset, the transcript keeps
 * its turns behind a session boundary so the History page can still read them.
 */
export function resetConversation(deps: {
  transcript: Pick<ReturnType<typeof createChatHistoryStore>, "startNewSession">;
  sessionStore?: Pick<ReturnType<typeof createSessionStore>, "clear">;
  sessionDiagnostics?: Pick<ReturnType<typeof createSessionDiagnosticsStore>, "clear">;
  /** Stops the in-flight turn the way the stop button does, before the reset frame goes out. */
  stopTurn?: () => void;
  /** Tells the preset's other windows, and this window's greeting, that a new session opened. */
  announceSessionReset?: () => void;
  /** Given on push, which keeps the conversation on the backend: it ends only when the frame lands. */
  push?: { sendReset(): boolean };
  /** Clears this preset's local-access session grants and cancels active commands best-effort. */
  clearLocalAccess?: () => Promise<void> | void;
  log: Logger;
}): void {
  deps.stopTurn?.();
  deps.sessionStore?.clear();
  deps.sessionDiagnostics?.clear();
  deps.transcript.startNewSession();
  deps.announceSessionReset?.();
  deps.push?.sendReset();
  if (deps.clearLocalAccess) {
    try {
      void Promise.resolve(deps.clearLocalAccess()).catch((err) => {
        deps.log.warn("local_access_clear_failed", { error: String(err) });
      });
    } catch (err) {
      deps.log.warn("local_access_clear_failed", { error: String(err) });
    }
  }
  deps.log.info("session_reset");
}
