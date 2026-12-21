// @vitest-environment jsdom

import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMessageBridge } from "../../io/bridge/message/message-bridge";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import { createBubbleDisplaySettings } from "../../settings/appearance/bubble-display-settings";
import {
  createMessageWindowSettings,
  type MessageWindowMode,
} from "../../settings/panels/message-window-settings";
import type { PersistedStorage } from "../../settings/persisted-store";
import { setLocale } from "../i18n";
import type { BubbleLook } from "../message/speech-bubble";
import { wireMessageSurfaces } from "./wire";

type TauriEvent = { event: string; id: number; payload: unknown };
type TauriHandler = (event: TauriEvent) => void;

// The Tauri boundary is the only fake here: its event bus carries the real bridges, and its
// windows answer the companion opener. Every YUI collaborator below runs for real.
const tauri = vi.hoisted(() => {
  const frames: Array<{ name: string; payload: unknown }> = [];
  const listeners = new Map<string, Set<TauriHandler>>();
  const windows = new Map<
    string,
    { show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn> }
  >();
  const emit = vi.fn<typeof import("@tauri-apps/api/event").emit>();
  const listen = vi.fn<typeof import("@tauri-apps/api/event").listen>();
  const getByLabel =
    vi.fn<typeof import("@tauri-apps/api/webviewWindow").WebviewWindow.getByLabel>();
  return { frames, listeners, windows, emit, listen, getByLabel };
});

vi.mock("@tauri-apps/api/event", () => ({ emit: tauri.emit, listen: tauri.listen }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: { getByLabel: tauri.getByLabel },
}));

const cleanups: Array<() => void> = [];

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const listenerCount = (name: string): number => tauri.listeners.get(name)?.size ?? 0;
const framesNamed = (name: string): Array<{ name: string; payload: unknown }> =>
  tauri.frames.filter((frame) => frame.name === name);

type LineEvent = { look: BubbleLook } | null;

function memoryStorage<T extends object>(): PersistedStorage<T> {
  let value: T | null = null;
  return {
    load: () => (value ? { ...value } : null),
    save: (next) => {
      value = { ...next };
    },
  };
}

beforeEach(() => {
  tauri.frames.length = 0;
  tauri.listeners.clear();
  tauri.windows.clear();
  for (const label of ["message", "message-a"]) {
    tauri.windows.set(label, { show: vi.fn(async () => {}), hide: vi.fn(async () => {}) });
  }
  tauri.emit.mockImplementation(async (name, payload) => {
    tauri.frames.push({ name, payload });
    for (const cb of [...(tauri.listeners.get(name) ?? [])]) {
      cb({ event: name, id: 0, payload });
    }
  });
  tauri.listen.mockImplementation(async (name, handler) => {
    let set = tauri.listeners.get(name);
    if (!set) {
      set = new Set();
      tauri.listeners.set(name, set);
    }
    const cb = handler as unknown as TauriHandler;
    set.add(cb);
    return () => {
      set!.delete(cb);
    };
  });
  tauri.getByLabel.mockImplementation(
    async (label) => (tauri.windows.get(label) ?? null) as unknown as WebviewWindow | null,
  );
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  setLocale("en");
});

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  await settle();
  document.body.innerHTML = "";
  setLocale("en");
  vi.unstubAllGlobals();
});

async function setup(
  opts: {
    mode?: MessageWindowMode;
    bound?: boolean;
    shown?: boolean;
    look?: () => BubbleLook;
  } = {},
) {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  cleanups.push(() => mount.remove());
  let name = "Yui";
  const nameListeners = new Set<() => void>();
  const characterName = {
    get: () => name,
    subscribe: (cb: () => void) => {
      nameListeners.add(cb);
      return () => {
        nameListeners.delete(cb);
      };
    },
  };
  const rename = (next: string): void => {
    name = next;
    for (const cb of [...nameListeners]) cb();
  };
  const shownListeners = new Set<(on: boolean) => void>();
  const shown = {
    get: () => opts.shown ?? false,
    subscribe: (cb: (on: boolean) => void) => {
      shownListeners.add(cb);
      return () => {
        shownListeners.delete(cb);
      };
    },
  };
  const messageWindowSettings = createMessageWindowSettings({ storage: memoryStorage() });
  if (opts.mode) messageWindowSettings.setMode(opts.mode);
  const bubbleDisplaySettings = createBubbleDisplaySettings({ storage: memoryStorage() });
  cleanups.push(() => {
    messageWindowSettings.dispose();
    bubbleDisplaySettings.dispose();
  });
  const settingsBridge = createSettingsBridge(undefined, { windowKind: "pet" });
  cleanups.push(() => settingsBridge.dispose());
  // The mocked Tauri event module resolves its first dynamic import on a microtask; let it
  // land before the wiring creates the message bridge on the same module.
  await settle();
  const teardowns: Array<() => void> = [];
  const register = (fn: () => void): void => {
    teardowns.push(fn);
  };
  const result = wireMessageSurfaces({
    boundId: opts.bound ? "a" : null,
    settingsBridge,
    transcript: { entriesAfterLastBoundary: () => [] },
    characterName,
    mount,
    tool: { showTool: vi.fn(), finishTool: vi.fn(), hideTool: vi.fn() },
    bubbleDisplaySettings,
    look: opts.look,
    voiceAvailable: () => true,
    messageWindowSettings,
    shown,
    register,
  });
  cleanups.push(() => {
    for (const fn of teardowns.splice(0).reverse()) fn();
  });
  const take = (index: number): void => {
    const fn = teardowns[index]!;
    teardowns[index] = () => {};
    fn();
  };
  return {
    mount,
    result,
    teardowns,
    take,
    messageWindowSettings,
    bubbleDisplaySettings,
    settingsBridge,
    rename,
    nameListeners,
    shown,
  };
}

describe("wireMessageSurfaces", () => {
  it("sends the character's name to the message window, and again when it changes", async () => {
    const receiver = createMessageBridge(undefined, { windowKind: "message" });
    cleanups.push(() => receiver.dispose());
    const names: string[] = [];
    receiver.onSurface((op) => {
      if (op.op === "name") names.push(op.name);
    });
    await settle();

    const { rename } = await setup({ mode: "docked" });
    await settle();
    expect(names).toEqual(["Yui"]);

    rename("Perlica");
    await settle();
    expect(names).toEqual(["Yui", "Perlica"]);
  });

  it("builds the bound remote half and targets its companion, which hears Step aside too", async () => {
    const { result, teardowns } = await setup({ mode: "popped", bound: true });
    await settle();

    expect(result.remote).not.toBeNull();
    expect(teardowns).toHaveLength(5);
    const companion = tauri.windows.get("message-a")!;
    expect(tauri.getByLabel).toHaveBeenCalledWith("message-a");
    expect(companion.show).toHaveBeenCalledOnce();

    const stepAside = [...(tauri.listeners.get("step_aside") ?? [])];
    expect(stepAside).toHaveLength(1);
    stepAside[0]!({
      event: "step_aside",
      id: 0,
      payload: { manual: true, presentation: false },
    });
    await settle();
    expect(companion.hide).toHaveBeenCalledOnce();
  });

  it("pins the effective mode to docked where there is no second window", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", undefined);
    vi.stubGlobal("BroadcastChannel", undefined);
    const { result } = await setup({ mode: "popped" });

    expect(result.getMode()).toBe("docked");
  });

  it("builds the character window's local surfaces in the compact variant", async () => {
    const { result, mount } = await setup({ mode: "docked" });

    result.surfaces.hideSpeech();

    expect(mount.querySelector(".yui-bubble")?.classList.contains("is-dismissing")).toBe(true);
  });

  it("reports a chat line on the character window's own bubble and stops after unsubscribe", async () => {
    const { result } = await setup({ mode: "docked" });
    const seen: LineEvent[] = [];
    const off = result.surfaces.onLineChange((line) => seen.push(line));

    result.surfaces.beginSpeech({ turn_id: "t1", event_name: "user.text_submitted" });
    expect(seen).toEqual([{ look: "cloud" }]);

    off();
    result.surfaces.hideSpeech();
    expect(seen).toEqual([{ look: "cloud" }]);
  });

  it("keeps the listener silent for a line of hers begun in the popped message window", async () => {
    const { result, messageWindowSettings } = await setup({ mode: "popped" });
    const seen: LineEvent[] = [];
    result.surfaces.onLineChange((line) => seen.push(line));

    result.surfaces.beginSpeech({ turn_id: "t1", event_name: "user.text_submitted" });
    expect(seen).toEqual([]);

    messageWindowSettings.setMode("docked");
    result.surfaces.beginSpeech({ turn_id: "t2", event_name: "user.text_submitted" });
    expect(seen).toEqual([{ look: "cloud" }]);
  });

  it("wears the look option on the character window's bubble", async () => {
    const { result, mount } = await setup({ mode: "docked", look: () => "paper" });

    result.surfaces.beginSpeech({ turn_id: "t1", event_name: "user.text_submitted" });

    expect(mount.querySelector<HTMLElement>(".yui-bubble")?.dataset.look).toBe("paper");
  });

  it("returns the local, remote, and routed surfaces it built", async () => {
    const { result, mount } = await setup({ mode: "docked" });
    await settle();

    expect(mount.contains(result.local.el)).toBe(true);
    expect(mount.querySelector(".yui-plate")).not.toBeNull();
    expect(result.surfaces.el).toBe(result.local.el);
    expect(result.surfaces.chipColumn).toBe(result.local.chipColumn);
    expect(result.surfaces.askChipSlot).toBe(result.local.askChipSlot);
    expect(result.remote).not.toBeNull();
  });

  it("registers the name subscription, the bridge, the router, the stream, then the window-mode teardown", async () => {
    const receiver = createMessageBridge(undefined, { windowKind: "message" });
    cleanups.push(() => receiver.dispose());
    const names: string[] = [];
    receiver.onSurface((op) => {
      if (op.op === "name") names.push(op.name);
    });
    const submitted: string[] = [];
    await settle();
    const { result, mount, teardowns, take, rename, nameListeners, messageWindowSettings } =
      await setup({ mode: "docked", bound: true });
    result.remote!.onSubmit((text) => submitted.push(text));
    await settle();

    expect(teardowns).toHaveLength(5);
    expect(names).toEqual(["Yui"]);
    expect(nameListeners.size).toBe(1);

    take(0);
    expect(nameListeners.size).toBe(0);
    rename("Perlica");
    await settle();
    expect(names).toEqual(["Yui"]);

    receiver.emitControl({ op: "submit", text: "first", images: [], threads: [] });
    await settle();
    expect(submitted).toEqual(["first"]);
    take(1);
    receiver.emitControl({ op: "submit", text: "second", images: [], threads: [] });
    await settle();
    expect(submitted).toEqual(["first"]);

    expect(mount.contains(result.local.el)).toBe(true);
    take(2);
    expect(mount.contains(result.local.el)).toBe(false);

    expect(listenerCount("yui://speech-stream-ask")).toBe(1);
    expect(listenerCount("yui://speech-stream-control")).toBe(1);
    take(3);
    expect(listenerCount("yui://speech-stream-ask")).toBe(0);
    expect(listenerCount("yui://speech-stream-control")).toBe(0);

    const companion = tauri.windows.get("message-a")!;
    companion.show.mockClear();
    companion.hide.mockClear();
    take(4);
    messageWindowSettings.setMode("docked");
    messageWindowSettings.setMode("popped");
    await settle();
    expect(companion.show).not.toHaveBeenCalled();
    expect(companion.hide).not.toHaveBeenCalled();
  });
});

it("sends the stream half's ops over the window's bridge, stamped with the preset, without disposing it", async () => {
  const { result, settingsBridge, teardowns } = await setup({
    mode: "docked",
    bound: true,
    shown: true,
  });
  await settle();
  const keepAlive = vi.fn();
  settingsBridge.onSettingsChanged(keepAlive);
  await settle();

  result.surfaces.quoteTrigger("hello");
  await settle();
  expect(framesNamed("yui://speech-stream").at(-1)?.payload).toMatchObject({
    payload: { preset: "a", op: { op: "quote-trigger", text: "hello" } },
  });

  for (const fn of teardowns.splice(0).reverse()) fn();
  await settle();
  const sibling = createSettingsBridge(undefined, { windowKind: "settings" });
  cleanups.push(() => sibling.dispose());
  await sibling.listening();
  sibling.emitSettingsChanged();
  await settle();
  expect(keepAlive).toHaveBeenCalledOnce();
});
