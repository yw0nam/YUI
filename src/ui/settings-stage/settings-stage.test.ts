// @vitest-environment jsdom
// The stage's foot re-reads its own character on each source a change can arrive through.
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createEndpointsSettings,
  localStorageEndpointsStorage,
} from "../../settings/backend/endpoints-settings";
import { createPetWindows } from "../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../settings/preset/preset-registry";
import { setLocale } from "../i18n";
import { createSettingsStage } from "./settings-stage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settingsChanged = new Set<() => void>();
let stage: { dispose(): void } | undefined;

function mount() {
  const app = document.body.appendChild(document.createElement("div"));
  const presetRegistry = createPresetRegistry();
  const endpointsSettings = createEndpointsSettings({ storage: localStorageEndpointsStorage() });
  stage = createSettingsStage({
    mount: app,
    presetRegistry,
    petWindows: createPetWindows(),
    boundId: null,
    getDefaultChatApi: () => undefined,
    endpointsSettings,
    onSettingsChanged: (cb) => {
      settingsChanged.add(cb);
      return () => settingsChanged.delete(cb);
    },
  });
  const shown = () =>
    [".yui-settings-stage__name", ".yui-settings-stage__meta"].map(
      (s) => app.querySelector(s)?.textContent,
    );
  return { presetRegistry, endpointsSettings, shown };
}

describe("createSettingsStage", () => {
  beforeEach(() => {
    setLocale("en");
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "default",
        list: [
          { id: "default", name: "Yui" },
          { id: "b", name: "Mio" },
        ],
      }),
    );
  });

  afterEach(() => {
    act(() => stage?.dispose());
    stage = undefined;
    settingsChanged.clear();
    localStorage.clear();
    history.replaceState(null, "", "/");
    setLocale("en");
    document.body.innerHTML = "";
  });

  it("follows a rename of its character and a new language", () => {
    const { presetRegistry, shown } = mount();

    act(() => void presetRegistry.rename("default", "Yuna"));
    expect(shown()).toEqual(["Yuna", "Main window"]);
    act(() => setLocale("ko"));

    expect(shown()).toEqual(["Yuna", "기본 창"]);
  });

  it("shows the default card name when unnamed, and Unnamed character when blank", () => {
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "default",
        list: [
          { id: "default", name: "default" },
          { id: "b", name: "Mio" },
        ],
      }),
    );
    localStorage.setItem(
      "yui.agent",
      JSON.stringify({ reasoning_effort: "default", send_card: true, card: { name: "Yui" } }),
    );
    const { shown } = mount();
    expect(shown()).toEqual(["Yui", "Main window"]);

    localStorage.setItem(
      "yui.agent",
      JSON.stringify({ reasoning_effort: "default", send_card: true, card: { name: "" } }),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "yui.agent" }));
    });
    expect(shown()).toEqual(["Unnamed character", "Main window"]);
  });
});
