/** reset-conversation.test.ts — Start fresh awaits clearing preset folder access before announcing the new session. */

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
  it("awaits clearing preset folder access before announcing the new session and resetting push", async () => {
    const order: string[] = [];
    let finishClear!: () => void;
    const clearLocalAccess = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          order.push("clearStart");
          finishClear = () => {
            order.push("clearDone");
            resolve();
          };
        }),
    );

    const pending = resetConversation({
      transcript: { startNewSession: () => order.push("startNewSession") },
      sessionStore: { clear: () => order.push("clearSession") },
      sessionDiagnostics: { clear: () => order.push("clearDiagnostics") },
      stopTurn: () => order.push("stopTurn"),
      clearLocalAccess,
      announceSessionReset: () => order.push("announce"),
      push: {
        sendReset: () => {
          order.push("sendReset");
          return true;
        },
      },
      log: makeLog(),
    });

    expect(order).toEqual([
      "stopTurn",
      "clearSession",
      "clearDiagnostics",
      "startNewSession",
      "clearStart",
    ]);

    finishClear();
    await pending;

    expect(order).toEqual([
      "stopTurn",
      "clearSession",
      "clearDiagnostics",
      "startNewSession",
      "clearStart",
      "clearDone",
      "announce",
      "sendReset",
    ]);
  });

  it("logs a warning and still announces the reset when clearLocalAccess rejects or throws", async () => {
    const announce = vi.fn();
    const sendReset = vi.fn(() => true);
    const log = makeLog();

    await resetConversation({
      transcript: { startNewSession: vi.fn() },
      announceSessionReset: announce,
      push: { sendReset },
      clearLocalAccess: () => Promise.reject(new Error("ipc down")),
      log,
    });

    expect(announce).toHaveBeenCalledTimes(1);
    expect(sendReset).toHaveBeenCalledTimes(1);
    expect(log.warn).toHaveBeenCalledWith("local_access_clear_failed", {
      error: "Error: ipc down",
    });

    await resetConversation({
      transcript: { startNewSession: vi.fn() },
      announceSessionReset: announce,
      push: { sendReset },
      clearLocalAccess: () => {
        throw new Error("sync boom");
      },
      log,
    });

    expect(announce).toHaveBeenCalledTimes(2);
    expect(sendReset).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledWith("local_access_clear_failed", {
      error: "Error: sync boom",
    });
  });
});
