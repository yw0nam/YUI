// @vitest-environment jsdom

/**
 * stt-server-settings.test.ts — the device-wide STT server overrides (address, model, language).
 *
 * Pins src/settings/backend/stt-server-settings.ts: createSttServerSettings, mergeSttServer and the
 * field table the Listening page's form resets by.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../contract";
import { createSettingsStores } from "../settings-stores";
import { createSttServerSettings, mergeSttServer } from "./stt-server-settings";

const EMPTY = { stt_base_url: "", stt_model: "", stt_language: "" };

function base(): EndpointsConfig {
  return {
    chat_base_url: "http://localhost:8643/v1",
    stt_base_url: "http://localhost:5517/v1",
    stt_model: "bundled-model",
    stt_language: "ja",
    tts_base_url: "http://localhost:8092",
  };
}

afterEach(() => localStorage.clear());

describe("createSttServerSettings", () => {
  it("starts empty and coerces a stored non-string to ''", () => {
    const store = createSttServerSettings({
      storage: { load: () => ({ stt_base_url: 7, stt_model: "m" }) as never, save: () => {} },
    });
    expect(store.get()).toEqual({ ...EMPTY, stt_model: "m" });
  });

  it("is one setting for every preset: a second preset's stores read the address the first wrote", () => {
    createSettingsStores().sttServerSettings.set({ stt_base_url: "https://stt.test/v1" });
    createSettingsStores().endpointsSettings.set({ chat_base_url: "https://chat.test/v1" });
    localStorage.setItem(
      "yui.presets",
      JSON.stringify({
        active: "ab12cd34",
        list: [
          { id: "default", name: "default" },
          { id: "ab12cd34", name: "Second" },
        ],
      }),
    );

    const second = createSettingsStores();

    expect(second.sttServerSettings.get().stt_base_url).toBe("https://stt.test/v1");
    expect(localStorage.getItem("yui.stt-server")).toContain("https://stt.test/v1");
    expect(second.endpointsSettings.get().chat_base_url).toBe("");
  });
});

describe("mergeSttServer", () => {
  it("layers the trimmed address, model and language onto the base and leaves the rest", () => {
    const out = mergeSttServer(base(), {
      stt_base_url: "  https://stt.test/v1  ",
      stt_model: " whisper-large-v3-turbo ",
      stt_language: " en ",
    });
    expect(out).toEqual({
      ...base(),
      stt_base_url: "https://stt.test/v1",
      stt_model: "whisper-large-v3-turbo",
      stt_language: "en",
    });
  });

  it("keeps the bundled values for an empty override and for an invalid address", () => {
    expect(mergeSttServer(base(), EMPTY)).toEqual(base());
    expect(mergeSttServer(base(), { ...EMPTY, stt_base_url: "localhost:5517" })).toEqual(base());
  });
});
