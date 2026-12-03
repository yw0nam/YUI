import { describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../contract";
import { createProactiveSettings } from "../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../settings/cues/schedule-settings";
import { createFreeProactive } from "./free-proactive";

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai";

function makeEndpoints(chatBaseUrl: string): EndpointsConfig {
  return {
    chat_base_url: chatBaseUrl,
    stt_base_url: "",
    tts_base_url: "",
    chat_api: "chat_completions",
    broker_base_url: "",
  };
}

describe("createFreeProactive", () => {
  it.each([
    [GEMINI_URL, true, true, true],
    [` ${GEMINI_URL} `, true, false, true],
    [GEMINI_URL, false, true, true],
    [GEMINI_URL, false, false, false],
    ["http://127.0.0.1:8646", true, true, false],
  ])("isActive() for url=%j proactive=%s schedule=%s -> %s", (url, proactiveEnabled, scheduleEnabled, expected) => {
    const proactiveSettings = createProactiveSettings({ locale: "en" });
    const scheduleSettings = createScheduleSettings({ locale: "en" });
    proactiveSettings.setEnabled(proactiveEnabled);
    scheduleSettings.setEnabled(scheduleEnabled);

    const fp = createFreeProactive({
      getEndpoints: () => makeEndpoints(url),
      proactiveSettings,
      scheduleSettings,
    });

    expect(fp.isActive()).toBe(expected);
  });

  it("stop() turns both proactive and schedule settings off", () => {
    const proactiveSettings = createProactiveSettings({ locale: "en" });
    const scheduleSettings = createScheduleSettings({ locale: "en" });
    proactiveSettings.setEnabled(true);
    scheduleSettings.setEnabled(true);

    const fp = createFreeProactive({
      getEndpoints: () => makeEndpoints(GEMINI_URL),
      proactiveSettings,
      scheduleSettings,
    });

    expect(fp.isActive()).toBe(true);
    fp.stop();

    expect(proactiveSettings.get().enabled).toBe(false);
    expect(scheduleSettings.get().enabled).toBe(false);
    expect(fp.isActive()).toBe(false);
  });
});
