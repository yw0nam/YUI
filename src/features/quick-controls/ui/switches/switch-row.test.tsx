// @vitest-environment jsdom
/** switch-row.test.tsx — StoreSwitchRow's lock and the Voice tab's TTS row. */

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMessageWindowSettings } from "../../../../settings/panels/message-window-settings";
import { createFlagSettings } from "../../../../settings/persisted-store";
import { setLocale } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs } from "../test-helpers";
import { StoreSwitchRow, type SwitchRowLock } from "./store-switch-row";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const log = { debug() {}, info() {}, warn() {}, error() {} };

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/** The message-window switch over its store, locked while `shown` holds. */
function build({
  messageWindowSettings,
}: {
  messageWindowSettings: ReturnType<typeof createMessageWindowSettings>;
}) {
  let shown = true;
  const listeners = new Set<(shown: boolean) => void>();
  const lock: SwitchRowLock = {
    reasonKey: "message_window.locked_unified",
    get: () => shown,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const { container } = render(
    <StoreSwitchRow
      className="yui-message-window-switch"
      labelKey="message_window.label"
      subKey="message_window.sub"
      ariaKey="message_window.aria"
      store={{
        get: () => ({ enabled: messageWindowSettings.get().mode === "popped" }),
        setEnabled: (on) => messageWindowSettings.setMode(on ? "popped" : "docked"),
        subscribe: messageWindowSettings.subscribe,
      }}
      lock={lock}
      log={log}
    />,
  );
  const unlock = () =>
    act(() => {
      shown = false;
      for (const cb of listeners) cb(false);
    });
  return { el: container, unlock };
}

describe("StoreSwitchRow — a lock", () => {
  it("locks the row with its reason while the lock holds", () => {
    const messageWindowSettings = createMessageWindowSettings();
    const { el, unlock } = build({ messageWindowSettings });
    const button = el.querySelector<HTMLButtonElement>(".yui-message-window-switch")!;
    const sub = () => button.closest(".yui-row")?.querySelector(".yui-row__sub")?.textContent;

    expect(button.disabled).toBe(true);
    expect(sub()).toBe("Off while the unified chat window shows");
    act(() => button.click());
    expect(messageWindowSettings.get().mode).toBe("docked");

    unlock();

    expect(button.disabled).toBe(false);
    expect(sub()).toBe("Speech and typing live in a window you can drag anywhere");
  });

  it("shows a locked row off and its stored on state again once unlocked", () => {
    const messageWindowSettings = createMessageWindowSettings();
    messageWindowSettings.setMode("popped");
    const { el, unlock } = build({ messageWindowSettings });
    const button = el.querySelector<HTMLButtonElement>(".yui-message-window-switch")!;

    expect(button.getAttribute("aria-checked")).toBe("false");
    expect(messageWindowSettings.get().mode).toBe("popped");

    unlock();

    expect(button.getAttribute("aria-checked")).toBe("true");
  });
});

describe("StoreSwitchRow — the TTS row", () => {
  function buildPanel(extra: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({
      ...defaultQcArgs(document.body.appendChild(document.createElement("div"))),
      ...extra,
    });
  }

  it("renders the TTS row with its new name when the panel has a TTS store", () => {
    const qc = buildPanel({ ttsSettings: createFlagSettings(true) });
    qc.open({ page: "voice" });
    const row = qc.el.querySelector(".yui-tts-switch")?.closest(".yui-row");

    expect(row?.querySelector(".yui-row__label")?.textContent).toBe("Speak replies aloud");
    expect(row?.querySelector(".yui-row__sub")).toBeNull();
    expect(row?.querySelector('[aria-hidden="true"][data-icon]')).toBeNull();
    qc.dispose();
  });

  it("renders no TTS row and no empty group without a TTS store", () => {
    const qc = buildPanel({});
    qc.open({ page: "voice" });

    expect(qc.el.querySelector("#yui-panel-voice .yui-tts-switch")).toBeNull();
    expect(
      [...qc.el.querySelectorAll("#yui-panel-voice .yui-group")].filter(
        (g) => g.childElementCount === 0,
      ),
    ).toEqual([]);
    qc.dispose();
  });
});
