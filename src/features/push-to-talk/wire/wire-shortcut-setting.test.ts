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
  it("applies the stored shortcut at start, then once per store change", () => {
    const { petBridge } = pair();
    const apply = vi.fn(async (_next: string) => {});
    const store = fakeStore();
    let effective = "Ctrl+Shift+K";
    const dispose = wireShortcutSetting({
      bound: false,
      store,
      getPushToTalk: () => effective,
      shortcut: { apply },
      refused: createRefusedShortcut(),
      bridge: petBridge,
    });
    expect(apply.mock.calls).toEqual([["Ctrl+Shift+K"]]);

    effective = "";
    store.change();

    expect(apply.mock.calls).toEqual([["Ctrl+Shift+K"], [""]]);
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

  it("applies and publishes nothing in a bound window", () => {
    const { petBridge, settingsBridge } = pair();
    const refused = createRefusedShortcut();
    const apply = vi.fn(async () => {});
    const store = fakeStore();
    const dispose = wireShortcutSetting({
      bound: true,
      store,
      getPushToTalk: () => "Ctrl+Shift+K",
      shortcut: { apply },
      refused,
      bridge: petBridge,
    });
    store.change();
    refused.set("Ctrl+Shift+K");
    const mirror = createMirroredRefusedShortcut({ bridge: settingsBridge });

    expect(apply).not.toHaveBeenCalled();
    expect(mirror.get()).toBeNull();
    dispose();
    mirror.dispose();
  });
});
