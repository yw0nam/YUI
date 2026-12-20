// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { BridgeTransport } from "../../../io/bridge/core/bridge-core";
import { createSettingsBridge } from "../../../io/bridge/settings-bridge";
import { createMirroredRefusedShortcut, createRefusedShortcut } from "../io/refused-shortcut";
import { wireShortcutSetting } from "./wire-shortcut-setting";

function createFakeTransport(): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  return {
    emit(name, payload) {
      for (const cb of [...(listeners.get(name) ?? [])]) cb(payload);
    },
    listen(name, cb) {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(cb);
      return () => set?.delete(cb);
    },
  };
}

function fakeStore() {
  const listeners = new Set<(settings: { accelerator: string | null }) => void>();
  return {
    subscribe(cb: (settings: { accelerator: string | null }) => void) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    change() {
      for (const cb of [...listeners]) cb({ accelerator: null });
    },
  };
}

function pair() {
  const transport = createFakeTransport();
  return {
    petBridge: createSettingsBridge(transport, { windowKind: "pet" }),
    settingsBridge: createSettingsBridge(transport, { windowKind: "settings" }),
  };
}

describe("wireShortcutSetting", () => {
  it("applies the effective shortcut once on a store change", () => {
    const { petBridge } = pair();
    const apply = vi.fn(async (_next: string) => {});
    const store = fakeStore();
    const dispose = wireShortcutSetting({
      bound: false,
      store,
      getPushToTalk: () => "Ctrl+Shift+K",
      shortcut: { apply },
      refused: createRefusedShortcut(),
      bridge: petBridge,
    });

    store.change();

    expect(apply.mock.calls).toEqual([["Ctrl+Shift+K"]]);
    dispose();
  });

  it("applies an empty accelerator when the shortcut is cleared", () => {
    const { petBridge } = pair();
    const apply = vi.fn(async (_next: string) => {});
    const store = fakeStore();
    const dispose = wireShortcutSetting({
      bound: false,
      store,
      getPushToTalk: () => "",
      shortcut: { apply },
      refused: createRefusedShortcut(),
      bridge: petBridge,
    });

    store.change();

    expect(apply.mock.calls).toEqual([[""]]);
    dispose();
  });

  it("reads a refusal set before a mirror exists", () => {
    const { petBridge, settingsBridge } = pair();
    const refused = createRefusedShortcut();
    const dispose = wireShortcutSetting({
      bound: false,
      store: fakeStore(),
      getPushToTalk: () => "",
      shortcut: { apply: vi.fn(async () => {}) },
      refused,
      bridge: petBridge,
    });

    refused.set("Ctrl+Shift+K");
    const mirror = createMirroredRefusedShortcut({ bridge: settingsBridge });

    expect(mirror.get()).toBe("Ctrl+Shift+K");
    dispose();
    mirror.dispose();
  });

  it("applies and publishes only when unbound", () => {
    const { petBridge, settingsBridge } = pair();
    const unboundApply = vi.fn(async (_next: string) => {});
    const unboundStore = fakeStore();
    const disposeUnbound = wireShortcutSetting({
      bound: false,
      store: unboundStore,
      getPushToTalk: () => "Ctrl+Shift+K",
      shortcut: { apply: unboundApply },
      refused: createRefusedShortcut(),
      bridge: petBridge,
    });
    unboundStore.change();
    expect(unboundApply.mock.calls).toEqual([["Ctrl+Shift+K"]]);
    disposeUnbound();

    const boundRefused = createRefusedShortcut();
    const boundApply = vi.fn(async () => {});
    const boundStore = fakeStore();
    const disposeBound = wireShortcutSetting({
      bound: true,
      store: boundStore,
      getPushToTalk: () => "Ctrl+Shift+K",
      shortcut: { apply: boundApply },
      refused: boundRefused,
      bridge: petBridge,
    });
    boundStore.change();
    boundRefused.set("Ctrl+Shift+K");
    const mirror = createMirroredRefusedShortcut({ bridge: settingsBridge });

    expect(boundApply).not.toHaveBeenCalled();
    expect(mirror.get()).toBeNull();
    disposeBound();
    mirror.dispose();
  });
});
