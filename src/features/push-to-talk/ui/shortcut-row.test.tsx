// @vitest-environment jsdom
/**
 * shortcut-row.test.tsx — Push to talk shortcut row through createPushToTalkRow:
 * recording, commit, cancel, repeat suppression, Space keyup suppression, clearing,
 * key refusals, OS refusal mirror, no-STT notice, and stable role="status" node.
 */

import { within } from "@testing-library/dom";
import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import type { Logger } from "../../../logger";
import { createSttServerSettings } from "../../../settings/backend/stt-server-settings";
import {
  createPushToTalkSettings,
  mergePushToTalk,
} from "../../../settings/voice/push-to-talk-settings";
import type { Os } from "../../../tauri-env";
import { TooltipHost } from "../../../ui/controls/tooltip";
import { setLocale } from "../../../ui/i18n";
import { createRefusedShortcut } from "../io/refused-shortcut";
import { createPushToTalkRow } from "./shortcut-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ unmount(): void }> = [];

function mountRow({
  bundled = "",
  stored = null,
  os = "macos",
  sttUrl = "http://localhost:8178/v1",
}: {
  bundled?: string;
  stored?: string | null;
  os?: Os;
  sttUrl?: string;
} = {}) {
  const store = createPushToTalkSettings({
    storage: {
      load: () => (stored === null ? null : { accelerator: stored }),
      save: () => {},
    },
  });
  const refused = createRefusedShortcut();
  const sttServerSettings = createSttServerSettings();
  let currentSttUrl = sttUrl;
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
  const renderRow = createPushToTalkRow({
    store,
    getEffective: () => mergePushToTalk(bundled, store.get()),
    refused,
    getEndpoints: (): EndpointsConfig => ({
      chat_base_url: "",
      stt_base_url: currentSttUrl,
      tts_base_url: "",
    }),
    subscribeSttServer: sttServerSettings.subscribe,
    os,
    log,
  });

  const goToSttUrl = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => {
    root.render(<TooltipHost>{renderRow(goToSttUrl)}</TooltipHost>);
  });
  mounted.push({ unmount: () => root.unmount() });

  return {
    host,
    store,
    refused,
    goToSttUrl,
    setSttUrl(next: string) {
      currentSttUrl = next;
      act(() => sttServerSettings.set({ stt_base_url: next }));
    },
    trigger: () => host.querySelector<HTMLButtonElement>(".yui-push-to-talk__trigger"),
    field: () => host.querySelector<HTMLElement>(".yui-push-to-talk__field"),
    status: () => host.querySelector<HTMLElement>('[role="status"]'),
    clearButton: () =>
      within(host).queryByRole<HTMLButtonElement>("button", { name: "Clear shortcut" }),
  };
}

afterEach(() => {
  act(() => {
    for (const m of mounted.splice(0)) m.unmount();
  });
  document.body.innerHTML = "";
  setLocale("en");
  vi.restoreAllMocks();
});

describe("createPushToTalkRow", () => {
  it("records a shortcut on click, focuses the button, commits to the store, and keeps the status node", () => {
    const row = mountRow({ bundled: "", os: "macos" });
    const trigger = row.trigger();
    const status = row.status();
    expect(trigger).not.toBeNull();
    expect(status).not.toBeNull();
    expect(trigger!.textContent).toBe("Set shortcut");
    expect(trigger!.getAttribute("aria-label")).toBe(
      "Set shortcut, Push to talk shortcut, not set",
    );
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(trigger!);
    expect(document.activeElement).toBe(trigger);
    expect(trigger!.getAttribute("aria-pressed")).toBe("true");
    expect(trigger!.textContent).toBe("Press a shortcut");
    expect(status!.textContent).toBe("Esc to cancel");
    expect(row.status()).toBe(status);

    fireEvent.keyDown(trigger!, { code: "KeyK", key: "k", ctrlKey: true, altKey: true });
    expect(row.store.get()).toBe("Ctrl+Alt+K");
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
    expect(trigger!.textContent).toBe("⌃⌥K");
    expect(trigger!.getAttribute("aria-label")).toBe("Push to talk shortcut, Control Option K");
    expect(status!.textContent).toBe("Shortcut set to Control Option K.");
    expect(row.status()).toBe(status);
  });

  it("Escape cancels recording without changing the stored shortcut and prevents default", () => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos" });
    const trigger = row.trigger();
    const status = row.status();
    expect(trigger).not.toBeNull();
    expect(status).not.toBeNull();

    fireEvent.click(trigger!);
    expect(trigger!.textContent).toContain("Press a shortcut");
    expect(trigger!.textContent).toContain("Now");
    expect(trigger!.textContent).toContain("⌃⌥K");
    expect(status!.textContent).toBe("Esc to cancel · Delete to clear");

    const esc = new KeyboardEvent("keydown", {
      code: "Escape",
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      trigger!.dispatchEvent(esc);
    });

    expect(esc.defaultPrevented).toBe(true);
    expect(row.store.get()).toBeNull();
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
    expect(trigger!.textContent).toBe("⌃⌥K");
    expect(status!.textContent).toBe("Cancelled.");
  });

  it("prevents repeated Escape after cancel and suppresses the Space keyup that ends a recording", () => {
    const row = mountRow({ bundled: "", os: "windows" });
    const trigger = row.trigger();
    expect(trigger).not.toBeNull();

    fireEvent.click(trigger!);
    fireEvent.keyDown(trigger!, { code: "Escape", key: "Escape" });
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");

    const repeatEsc = new KeyboardEvent("keydown", {
      code: "Escape",
      key: "Escape",
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      trigger!.dispatchEvent(repeatEsc);
    });
    expect(repeatEsc.defaultPrevented).toBe(true);
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(trigger!);
    fireEvent.keyDown(trigger!, { code: "Space", key: " ", ctrlKey: true, altKey: true });
    expect(row.store.get()).toBe("Ctrl+Alt+Space");
    expect(trigger!.textContent).toBe("Ctrl+Alt+Space");
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");

    const repeatSpace = new KeyboardEvent("keydown", {
      code: "Space",
      key: " ",
      ctrlKey: true,
      altKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      trigger!.dispatchEvent(repeatSpace);
    });
    expect(repeatSpace.defaultPrevented).toBe(true);

    const spaceUp = new KeyboardEvent("keyup", {
      code: "Space",
      key: " ",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      trigger!.dispatchEvent(spaceUp);
    });
    expect(spaceUp.defaultPrevented).toBe(true);
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
  });

  it("starts recording on the next Space when the committed Space never sent its keyup", () => {
    const row = mountRow({ os: "macos" });
    const trigger = row.trigger()!;
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { code: "Space", key: " ", shiftKey: true, metaKey: true });
    expect(row.store.get()).toBe("Shift+Super+Space");

    fireEvent.keyDown(trigger, { code: "Space", key: " " });

    // An event left alone (true) is what lets the browser activate the button.
    expect(fireEvent.keyUp(trigger, { code: "Space", key: " " })).toBe(true);
  });

  it("Backspace clears to empty string and the clear button clears and moves focus to the trigger", () => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos" });
    const trigger = row.trigger();
    const status = row.status();
    expect(trigger).not.toBeNull();
    expect(status).not.toBeNull();

    fireEvent.click(trigger!);
    fireEvent.keyDown(trigger!, { code: "Backspace", key: "Backspace" });

    expect(row.store.get()).toBe("");
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
    expect(trigger!.textContent).toBe("Set shortcut");
    expect(status!.textContent).toBe("Shortcut cleared.");

    act(() => row.store.set("Ctrl+Alt+K"));
    const clear = row.clearButton();
    expect(clear).not.toBeNull();
    expect(clear!.getAttribute("aria-label")).toBe("Clear shortcut");

    clear!.focus();
    fireEvent.click(clear!);
    expect(row.store.get()).toBe("");
    expect(document.activeElement).toBe(trigger);
    expect(trigger!.textContent).toBe("Set shortcut");
    expect(status!.textContent).toBe("Shortcut cleared.");
  });

  it.each([
    ["Escape", { code: "Escape", key: "Escape", shiftKey: true }],
    ["Backspace", { code: "Backspace", key: "Backspace", ctrlKey: true }],
  ])("refuses %s with a modifier instead of cancelling or clearing", (_key, init) => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos" });
    fireEvent.click(row.trigger()!);
    fireEvent.keyDown(row.trigger()!, init);

    expect(row.trigger()!.getAttribute("aria-pressed")).toBe("true");
    expect(row.field()!.classList.contains("is-error")).toBe(true);
    expect(row.store.get()).toBeNull();
  });

  it("blur and Tab cancel recording without changing the shortcut", () => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos" });
    const trigger = row.trigger();
    const status = row.status();
    expect(trigger).not.toBeNull();
    expect(status).not.toBeNull();

    fireEvent.click(trigger!);
    fireEvent.blur(trigger!);
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
    expect(trigger!.textContent).toBe("⌃⌥K");
    expect(status!.textContent).toBe("Cancelled.");

    fireEvent.click(trigger!);
    const tab = new KeyboardEvent("keydown", {
      code: "Tab",
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      trigger!.dispatchEvent(tab);
    });
    expect(tab.defaultPrevented).toBe(false);
    expect(trigger!.getAttribute("aria-pressed")).toBe("false");
    expect(trigger!.textContent).toBe("⌃⌥K");
  });

  it.each([
    [
      "macos" as const,
      { code: "KeyA", key: "a" },
      "Use a letter, number or Space with Control, Option or Command, or an F key.",
    ],
    [
      "windows" as const,
      { code: "KeyA", key: "a", shiftKey: true },
      "Use a letter, number or Space with Ctrl or Alt, or an F key.",
    ],
    [
      "macos" as const,
      { code: "KeyC", key: "c", metaKey: true },
      "Other apps need this shortcut. Pick another one.",
    ],
    [
      "windows" as const,
      { code: "KeyK", key: "k", metaKey: true },
      "Windows key shortcuts are reserved by the system. Pick another one.",
    ],
    [
      "windows" as const,
      { code: "F12", key: "F12" },
      "F12 is reserved by Windows. Pick another key.",
    ],
  ])("shows the refusal line on %s and stores nothing for a refused key", (os, keyEvent, expected) => {
    const row = mountRow({ bundled: "", os });
    const trigger = row.trigger();
    const status = row.status();
    expect(trigger).not.toBeNull();
    expect(status).not.toBeNull();

    fireEvent.click(trigger!);
    fireEvent.keyDown(trigger!, keyEvent);

    expect(row.store.get()).toBeNull();
    expect(trigger!.getAttribute("aria-pressed")).toBe("true");
    expect(row.field()!.classList.contains("is-error")).toBe(true);
    expect(status!.textContent).toBe(expected);
    expect(row.host.querySelector(".yui-push-to-talk__hint")?.textContent).toBe("Esc to cancel");
    expect(row.status()).toBe(status);
  });

  it("shows the OS refusal notice only when the refused mirror equals the effective accelerator", () => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos" });
    const status = row.status();
    const field = row.field();
    expect(status).not.toBeNull();
    expect(field).not.toBeNull();

    act(() => row.refused.set("Ctrl+Alt+K"));
    expect(field!.classList.contains("is-error")).toBe(true);
    expect(field!.querySelector('.yui-push-to-talk__trigger [data-icon="warn"]')).not.toBeNull();
    expect(status!.querySelector('[data-icon="warn"]')).toBeNull();
    expect(
      row.host.querySelector('.yui-push-to-talk__status [data-icon="warn"]')?.getAttribute("width"),
    ).toBe("18");
    expect(status!.textContent).toBe(
      "Not active. The system refused this shortcut. Pick another one.",
    );
    expect(row.status()).toBe(status);

    act(() => row.refused.set("Ctrl+Alt+J"));
    expect(field!.classList.contains("is-error")).toBe(false);
    expect(status!.textContent).toBe("");
    expect(row.status()).toBe(status);
  });

  it("shows the no-STT notice with its link while no STT server URL is set", () => {
    const row = mountRow({ bundled: "Ctrl+Alt+K", os: "macos", sttUrl: "" });
    const status = row.status();
    expect(status).not.toBeNull();
    expect(status!.textContent).toBe("No STT server is set. Add its URL to use this.");

    const link = within(row.host).queryByRole("button", { name: "Go to STT server URL" });
    expect(link).not.toBeNull();
    fireEvent.click(link!);
    expect(row.goToSttUrl).toHaveBeenCalledOnce();

    row.setSttUrl("http://localhost:8178/v1");
    expect(within(row.host).queryByRole("button", { name: "Go to STT server URL" })).toBeNull();
    expect(status!.textContent).toBe("");
    expect(row.status()).toBe(status);
  });
});
