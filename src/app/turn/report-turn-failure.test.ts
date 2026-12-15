import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../contract";
import { createProactiveSettings } from "../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../settings/cues/schedule-settings";
import { setLocale } from "../../ui/i18n";
import { createFreeProactive } from "./free-proactive";
import { createTurnFailureReporter } from "./report-turn-failure";

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai";

function makeEndpoints(chatBaseUrl: string): EndpointsConfig {
  return {
    chat_base_url: chatBaseUrl,
    stt_base_url: "",
    tts_base_url: "",
    chat_api: "chat_completions",
  };
}

function setup(
  opts: {
    inputOpen?: boolean;
    chatBaseUrl?: string;
    proactiveEnabled?: boolean;
    scheduleEnabled?: boolean;
  } = {},
) {
  const surfaces = {
    isInputOpen: () => opts.inputOpen ?? false,
    showInputError: vi.fn(),
  };
  const openSettings = vi.fn();
  const turnNotice = { show: vi.fn() };
  const showVoiceError = vi.fn();
  const proactiveSettings = createProactiveSettings({ locale: "en" });
  const scheduleSettings = createScheduleSettings({ locale: "en" });
  proactiveSettings.setEnabled(opts.proactiveEnabled ?? true);
  scheduleSettings.setEnabled(opts.scheduleEnabled ?? true);
  const freeProactive = createFreeProactive({
    getEndpoints: () => makeEndpoints(opts.chatBaseUrl ?? ""),
    proactiveSettings,
    scheduleSettings,
  });
  const report = createTurnFailureReporter({
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
    freeProactive,
  });
  return {
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
    proactiveSettings,
    scheduleSettings,
    report,
  };
}

describe("createTurnFailureReporter — 429 rate limit", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => setLocale("en"));

  it("posts a 429 notice with no action", () => {
    const s = setup({
      inputOpen: false,
      chatBaseUrl: GEMINI_URL,
      proactiveEnabled: true,
      scheduleEnabled: true,
    });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Usage limit reached · try again later",
      action: undefined,
      wrap: false,
    });
    expect(s.showVoiceError).not.toHaveBeenCalled();
    expect(s.openSettings).not.toHaveBeenCalled();
  });

  it("routes a 429 to the inline input error with no action when input is open", () => {
    const s = setup({
      inputOpen: true,
      chatBaseUrl: GEMINI_URL,
      proactiveEnabled: true,
      scheduleEnabled: true,
    });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.surfaces.showInputError).toHaveBeenCalledExactlyOnceWith(
      "Usage limit reached · try again later",
      undefined,
    );
    expect(s.turnNotice.show).not.toHaveBeenCalled();
  });
});
