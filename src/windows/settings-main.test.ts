// @vitest-environment jsdom

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock(
  "../logger",
  () =>
    ({
      initLogger: async () => {},
      createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
    }) satisfies Partial<typeof import("../logger")>,
);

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

it("marks the page with the saved language", async () => {
  localStorage.setItem("yui.locale", JSON.stringify("ko"));
  document.documentElement.lang = "en";

  await boot();

  expect(document.documentElement.lang).toBe("ko");
}, 15_000);

it("reopens the remounted panel on the tab the user was on when the language changes", async () => {
  await boot();
  await act(async () => fireEvent.click(document.querySelector("#yui-tab-voice")!));

  await relocale("ko", "YUI 설정");

  expect(document.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("yui-tab-voice");
}, 15_000);

it.each<[string, string, number]>([
  ["reloads", "/", 1],
  ["stays on its own preset in a bound window", "/?preset=a", 0],
])(
  "%s when the pet window's preset switch arrives over the settings bridge",
  async (_, url, reloads) => {
    history.replaceState(null, "", url);
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const list = [
      { id: "default", name: "default" },
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ];
    localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
    await boot();
    const { createSettingsBridge } = await import("../io/bridge/settings-bridge");
    const pet = createSettingsBridge(undefined, { windowKind: "pet" });

    localStorage.setItem("yui.presets", JSON.stringify({ active: "b", list }));
    await pet.emitPresetChanged({ active: "b" });
    // The channel delivers in order: once the window applies a later theme, it has read the switch.
    localStorage.setItem("yui.theme", JSON.stringify({ theme: "hearth" }));
    await pet.emitSettingsChanged();
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe("hearth"));

    expect(reload.mock.calls.length).toBe(reloads);
    pet.dispose();
  },
  15_000,
);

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
