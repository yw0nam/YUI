// @vitest-environment jsdom
// The pet window's boot: what it mounts in `#app` when graphics or configs fail to load.

import { within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSettingsBridge } from "../io/bridge/settings-bridge";

// The first boot of the file transforms the whole pet window graph.
vi.setConfig({ testTimeout: 15_000 });

const h = vi.hoisted(() => ({
  setTheme: vi.fn(async () => {}),
  /** Every native window created, by label and url. */
  created: [] as Array<{ label: string; url?: string }>,
  /** Every `set_click_through` invoke's `ignore` argument. */
  clickThrough: [] as boolean[],
  /** When set, createStageRenderer throws this error. */
  stageRendererError: null as Error | null,
}));

vi.mock(
  "../logger",
  () =>
    ({
      initLogger: async () => {},
      createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
    }) satisfies Partial<typeof import("../logger")>,
);
// WebGL: the stage stays out of jsdom.
vi.mock("../app/stage/stage-renderer", () => ({
  createStageRenderer: vi.fn<typeof import("../app/stage/stage-renderer").createStageRenderer>(
    () => {
      if (h.stageRendererError) throw h.stageRendererError;
      return {
        renderer: {
          onTick: () => () => {},
          getCharacterAnchor: () => null,
          setMouthOpen() {},
          stopMouth() {},
        } as never,
        ambient: {} as never,
        lockWheelZoom() {},
      };
    },
  ),
}));
// Any other native window call resolves to nothing; the test reads setTheme only.
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () =>
    new Proxy({ setTheme: h.setTheme }, { get: (t, k) => (t as never)[k] ?? (async () => {}) }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (
    command: string,
    args?: { options?: { label?: string; url?: string }; ignore?: boolean },
  ) => {
    if (command === "create_app_window" && args?.options?.label) {
      h.created.push({ label: args.options.label, url: args.options.url });
    }
    if (command === "set_click_through" && typeof args?.ignore === "boolean") {
      h.clickThrough.push(args.ignore);
    }
  },
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: async () => (h.created.length ? { once() {} } : null),
  },
}));

beforeEach(() => {
  vi.resetModules();
  h.created.length = 0;
  h.clickThrough.length = 0;
  h.stageRendererError = null;
  document.body.innerHTML = '<div id="app"></div>';
  // The configs never arrive, so the boot ends on the error card.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("no configs");
    }),
  );
});

afterEach(() => {
  window.dispatchEvent(new Event("beforeunload"));
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Boots the window; the error card in `#app` marks the end of the boot. */
async function bootToErrorCard(): Promise<void> {
  await import("./main");
  await vi.waitFor(() => expect(document.querySelector("#app .yui-boot-error")).not.toBeNull());
}

it("opens Permissions settings from the action of the status label's capture detail", async () => {
  localStorage.setItem(
    "yui.screenshot",
    JSON.stringify({ enabled: true, source: { kind: "monitor", index: 0 } }),
  );
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  await bootToErrorCard();

  document.querySelector<HTMLButtonElement>(".yui-status__capture")!.click();
  expect(document.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
    "Watching your screen",
  );
  document.querySelector<HTMLButtonElement>(".yui-status__detail .yui-status__action")?.click();

  await vi.waitFor(() =>
    expect(h.created.filter((w) => w.label === "settings")).toEqual([
      { label: "settings", url: "settings.html?page=connection&focus=permissions" },
    ]),
  );
});

it("opens Proactive settings from the action of the status label's screen-watch detail", async () => {
  localStorage.setItem("yui.screen", JSON.stringify({ enabled: true }));
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  await bootToErrorCard();

  document.querySelector<HTMLButtonElement>(".yui-status__screen")!.click();
  expect(document.querySelector(".yui-status__detail .yui-status__label")?.textContent).toBe(
    "Watching screen changes",
  );
  document.querySelector<HTMLButtonElement>(".yui-status__detail .yui-status__action")?.click();

  await vi.waitFor(() =>
    expect(h.created.filter((w) => w.label === "settings")).toEqual([
      { label: "settings", url: "settings.html?page=talk" },
    ]),
  );
});

it("hands its native window the stored theme, which the tray's settings window reads", async () => {
  localStorage.setItem("yui.theme", JSON.stringify({ theme: "hearth" }));
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  await bootToErrorCard();

  expect(h.setTheme).toHaveBeenCalledWith("dark");
});

it("reloads when another window switches the preset", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const list = [
    { id: "default", name: "default" },
    { id: "aaaa0001", name: "natsume" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  await bootToErrorCard();
  const settings = createSettingsBridge(undefined, { windowKind: "settings" });

  localStorage.setItem("yui.presets", JSON.stringify({ active: "aaaa0001", list }));
  await settings.emitPresetChanged({ active: "aaaa0001" });

  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  settings.dispose();
});

it("stops answering other windows once it unloads", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  const list = [
    { id: "default", name: "default" },
    { id: "aaaa0001", name: "natsume" },
  ];
  localStorage.setItem("yui.presets", JSON.stringify({ active: "default", list }));
  await bootToErrorCard();
  const settings = createSettingsBridge(undefined, { windowKind: "settings" });
  // A second listener, to know when the switch has been delivered.
  const witness = createSettingsBridge(undefined, { windowKind: "settings" });
  const heard = vi.fn();
  witness.onPresetChanged(heard);

  window.dispatchEvent(new Event("beforeunload"));
  localStorage.setItem("yui.presets", JSON.stringify({ active: "aaaa0001", list }));
  await settings.emitPresetChanged({ active: "aaaa0001" });

  await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
  // One more task, so a listener served after the witness has run too.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reload).not.toHaveBeenCalled();
  settings.dispose();
  witness.dispose();
});

it("ends Rest early from the status label's End now action", async () => {
  localStorage.setItem("yui.dnd", JSON.stringify({ choice: "until_off", startedAt: Date.now() }));
  await bootToErrorCard();

  const restBtn = document.querySelector<HTMLButtonElement>('[data-status-btn="rest"]');
  expect(restBtn).not.toBeNull();
  restBtn!.click();
  const endBtn = document.querySelector<HTMLButtonElement>(
    ".yui-status__detail .yui-status__action",
  );
  expect(endBtn?.textContent).toBe("End now");
  endBtn!.click();

  expect(JSON.parse(localStorage.getItem("yui.dnd") ?? "null")).toEqual({});
});

it("toggles voice input off from the status label's voice button", async () => {
  await bootToErrorCard();
  const settings = createSettingsBridge(undefined, { windowKind: "settings" });
  const states: string[] = [];
  settings.onVoiceState((s) => states.push(s.state));

  await settings.emitVoiceSet(true);
  await vi.waitFor(() => expect(states).toContain("listening"));

  const voiceBtn = document.querySelector<HTMLButtonElement>(".yui-status__voice");
  expect(voiceBtn).not.toBeNull();
  voiceBtn!.click();

  await vi.waitFor(() => expect(states.at(-1)).toBe("idle"));
  settings.dispose();
});

it("shows the graphics boot-failure card with Try again when createStageRenderer throws", async () => {
  h.stageRendererError = new Error("WebGL context creation failed");
  await bootToErrorCard();

  const card = document.querySelector<HTMLElement>("#app .yui-boot-error")!;
  expect(within(card).queryByRole("button", { name: "Try again" })).not.toBeNull();
});

it("takes clicks while the graphics card shows and lets them through after it is dismissed", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  h.stageRendererError = new Error("WebGL context creation failed");
  await bootToErrorCard();

  await vi.waitFor(() => expect(h.clickThrough).toEqual([false]));
  document.querySelector<HTMLButtonElement>(".yui-boot-error__dismiss")!.click();
  await vi.waitFor(() => expect(h.clickThrough).toEqual([false, true]));
});

it("takes clicks while the config boot-failure card shows and hides the status label when dismissed", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  await bootToErrorCard();

  await vi.waitFor(() => expect(h.clickThrough).toEqual([false]));
  expect(document.querySelector(".yui-status")).not.toBeNull();
  document.querySelector<HTMLButtonElement>(".yui-boot-error__dismiss")!.click();
  await vi.waitFor(() => expect(h.clickThrough).toEqual([false, true]));
  expect(document.querySelector(".yui-status")).toBeNull();
});

it("removes the config boot-failure card on window teardown without enabling click-through", async () => {
  await bootToErrorCard();

  vi.stubGlobal("__TAURI_INTERNALS__", {});
  window.dispatchEvent(new Event("beforeunload"));
  await vi.waitFor(() => expect(document.querySelector("#app .yui-boot-error")).toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(h.clickThrough).toEqual([]);
});
