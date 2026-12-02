// @vitest-environment jsdom

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../logger", () => ({
  initLogger: async () => {},
  createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
}));

// Each test boots a fresh settings-main; i18n is imported after the reset so a test drives the instance settings-main holds.
beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(async () => {
  window.dispatchEvent(new Event("beforeunload"));
  (await import("../ui/i18n")).setLocale("en");
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  localStorage.clear();
});

/** Boots the window and waits for the settings panel's tab rail. */
async function boot(): Promise<void> {
  await import("./settings-main");
  await vi.waitFor(() => expect(document.querySelector('[role="tab"]')).not.toBeNull());
}

/** Switches the app language and waits for the panel the change remounts. */
async function relocale(locale: "ko" | "ja", title: string): Promise<void> {
  const i18n = await import("../ui/i18n");
  await act(async () => i18n.setLocale(locale));
  await vi.waitFor(() => expect(document.title).toBe(title));
}

it("titles the settings window in the app language", async () => {
  const i18n = await import("../ui/i18n");
  i18n.setLocale("ko");

  await boot();
  expect(document.title).toBe("YUI 설정");

  await relocale("ja", "YUI 設定");
}, 15_000);

it("reopens the remounted panel on the tab the user was on when the language changes", async () => {
  await boot();
  await act(async () => fireEvent.click(document.querySelector("#yui-tab-listening")!));

  await relocale("ko", "YUI 설정");

  expect(document.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe(
    "yui-tab-listening",
  );
}, 15_000);

it("reloads when the pet window's preset switch arrives over the settings bridge", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const list = [
    { id: "default", name: "default" },
    { id: "aaaa0001", name: "natsume" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  await boot();
  const { createSettingsBridge } = await import("../io/bridge/settings-bridge");
  const pet = createSettingsBridge(undefined, { windowKind: "pet" });

  localStorage.setItem("yui.presets", JSON.stringify({ active: "aaaa0001", list }));
  await pet.emitPresetChanged({ active: "aaaa0001" });

  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  pet.dispose();
}, 15_000);

it("keeps its own character pinned on the desktop and hides voice input across locale remounts", async () => {
  history.replaceState(null, "", "/?preset=a");
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "Default" },
        { id: "a", name: "A" },
      ],
    }),
  );
  /** The bound character's "On the desktop" switch, and whether voice input shows. */
  const bound = () => {
    const row = [...document.querySelectorAll(".yui-chars__row")].find(
      (r) => r.querySelector(".yui-row__label")?.textContent === "A",
    );
    const own = row?.querySelector<HTMLButtonElement>('[role="switch"]');
    return {
      checked: own?.getAttribute("aria-checked"),
      disabled: own?.disabled,
      voiceInput: document.querySelector(".yui-voice-switch") !== null,
    };
  };
  await boot();
  expect(bound()).toEqual({ checked: "true", disabled: true, voiceInput: false });

  await relocale("ja", "YUI 設定");

  expect(bound()).toEqual({ checked: "true", disabled: true, voiceInput: false });
}, 15_000);
