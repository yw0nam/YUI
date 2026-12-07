/** Session reset tests: best-effort local-access grant clearing alongside reset. */

import { describe, expect, it, vi } from "vitest";
import type { Logger } from "../../../logger";
import { resetConversation } from "./reset-conversation";

function makeLog(): Logger {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe("resetConversation", () => {
  it("clears local access grants best-effort alongside session reset", () => {
    const startNewSession = vi.fn();
    const clearSession = vi.fn();
    const clearDiagnostics = vi.fn();
    const stopTurn = vi.fn();
    const announceSessionReset = vi.fn();
    const sendReset = vi.fn(() => true);
    const clearLocalAccess = vi.fn(() => Promise.resolve());
    const log = makeLog();

    resetConversation({
      transcript: { startNewSession },
      sessionStore: { clear: clearSession },
      sessionDiagnostics: { clear: clearDiagnostics },
      stopTurn,
      announceSessionReset,
      push: { sendReset },
      clearLocalAccess,
      log,
    });

    expect(stopTurn).toHaveBeenCalledTimes(1);
    expect(clearSession).toHaveBeenCalledTimes(1);
    expect(clearDiagnostics).toHaveBeenCalledTimes(1);
    expect(startNewSession).toHaveBeenCalledTimes(1);
    expect(announceSessionReset).toHaveBeenCalledTimes(1);
    expect(sendReset).toHaveBeenCalledTimes(1);
    expect(clearLocalAccess).toHaveBeenCalledTimes(1);
  });

  it("logs a warning and still completes the reset when clearLocalAccess rejects or throws", async () => {
    const startNewSession = vi.fn();
    const sendReset = vi.fn(() => true);
    const log = makeLog();

    const rejecting = vi.fn(() => Promise.reject(new Error("ipc down")));
    resetConversation({
      transcript: { startNewSession },
      push: { sendReset },
      clearLocalAccess: rejecting,
      log,
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(rejecting).toHaveBeenCalledTimes(1);
    expect(startNewSession).toHaveBeenCalledTimes(1);
    expect(sendReset).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith("local_access_clear_failed", {
      error: "Error: ipc down",
    });

    const throwing = vi.fn(() => {
      throw new Error("sync boom");
    });
    resetConversation({
      transcript: { startNewSession },
      push: { sendReset },
      clearLocalAccess: throwing,
      log,
    });

    expect(throwing).toHaveBeenCalledTimes(1);
    expect(startNewSession).toHaveBeenCalledTimes(2);
    expect(sendReset).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledWith("local_access_clear_failed", {
      error: "Error: sync boom",
    });
  });
});
