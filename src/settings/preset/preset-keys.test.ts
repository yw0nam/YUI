import { describe, expect, it } from "vitest";
import { PRESET_COPIED_KEYS, PRESET_KEYS, resolveStorageKey } from "./preset-keys";

describe("resolveStorageKey", () => {
  it.each([
    ["yui.message-window", "yui.ab12cd34.message-window"],
    ["yui.endpoints", "yui.ab12cd34.endpoints"],
    ["yui.chat-key", "yui.ab12cd34.chat-key"],
    ["yui.chat-id", "yui.ab12cd34.chat-id"],
    ["yui.agent", "yui.ab12cd34.agent"],
    ["yui.tts", "yui.ab12cd34.tts"],
    ["yui.tts-key", "yui.ab12cd34.tts-key"],
    ["yui.speaker", "yui.ab12cd34.speaker"],
    ["yui.chat_transcript", "yui.ab12cd34.chat_transcript"],
    ["yui.signal_history", "yui.ab12cd34.signal_history"],
    ["yui.context-history", "yui.ab12cd34.context-history"],
    ["yui.session_diagnostics", "yui.ab12cd34.session_diagnostics"],
    ["yui.previous-turn", "yui.ab12cd34.previous-turn"],
    ["yui.vrm", "yui.ab12cd34.vrm"],
    ["yui.filler", "yui.ab12cd34.filler"],
    ["yui.tts-params", "yui.ab12cd34.tts-params"],
    ["yui.dominant-hand", "yui.ab12cd34.dominant-hand"],
    ["yui.camera", "yui.ab12cd34.camera"],
    ["yui.motion_settings", "yui.ab12cd34.motion_settings"],
    ["yui.relations", "yui.ab12cd34.relations"],
    ["yui.greeting-pending", "yui.ab12cd34.greeting-pending"],
    ["yui.active-hours", "yui.ab12cd34.active-hours"],
    ["yui.speaking-reasons", "yui.ab12cd34.speaking-reasons"],
    ["yui.delegation_history", "yui.ab12cd34.delegation_history"],
  ])("prefixes the per-preset key %s with the active preset id", (key, expected) => {
    expect(resolveStorageKey(key, "ab12cd34")).toBe(expected);
  });

  it.each([
    "yui.vrm.user",
    "yui.speaker.user",
    "yui.stt",
    "yui.stt-key",
    "yui.vad",
    "yui.locale",
    "yui.presets",
    "yui.context-wording",
  ])("leaves the device-wide key %s unchanged", (key) => {
    expect(resolveStorageKey(key, "ab12cd34")).toBe(key);
  });

  it("leaves every key unchanged under the default preset", () => {
    expect(resolveStorageKey("yui.endpoints", "default")).toBe("yui.endpoints");
  });

  it("lists yui.active-hours among the preset keys a new preset does not copy", () => {
    expect(PRESET_COPIED_KEYS).not.toContain("yui.active-hours");
  });

  it("lists yui.speaking-reasons among the preset keys a new preset does not copy", () => {
    expect(PRESET_KEYS).toContain("yui.speaking-reasons");
    expect(PRESET_COPIED_KEYS).not.toContain("yui.speaking-reasons");
  });

  it("lists the dominant hand among the keys a new preset copies", () => {
    expect(PRESET_COPIED_KEYS).toContain("yui.dominant-hand");
  });
});
