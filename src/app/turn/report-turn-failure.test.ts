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

  it.each([
    [
      "active free Gemini",
      {
        chatBaseUrl: GEMINI_URL,
        proactiveEnabled: true,
        scheduleEnabled: true,
        source: "text" as const,
        wrap: true,
        stopsSettings: true,
      },
    ],
    [
      "non-Gemini server",
      {
        chatBaseUrl: "http://127.0.0.1:8646",
        proactiveEnabled: true,
        scheduleEnabled: true,
        source: "voice" as const,
        wrap: false,
        stopsSettings: false,
      },
    ],
  ])("posts 429 notice for %s", (_name, row) => {
    const s = setup({
      inputOpen: false,
      chatBaseUrl: row.chatBaseUrl,
      proactiveEnabled: row.proactiveEnabled,
      scheduleEnabled: row.scheduleEnabled,
    });

    s.report("network_drop", row.source, { status: 429, message: "quota exceeded" });

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Usage limit reached · try again later",
      action: row.stopsSettings
        ? { label: "Stop starting conversations", onClick: expect.any(Function) }
        : undefined,
      wrap: row.wrap,
    });
    if (row.stopsSettings) {
      const notice = s.turnNotice.show.mock.calls[0]![0];
      notice.action.onClick();
      expect(s.proactiveSettings.get().enabled).toBe(false);
      expect(s.scheduleSettings.get().enabled).toBe(false);
      expect(s.openSettings).not.toHaveBeenCalled();
    } else {
      expect(s.showVoiceError).toHaveBeenCalledExactlyOnceWith(
        "network_drop",
        "Usage limit reached · try again later",
      );
    }
  });

  it("routes Stop starting conversations to showInputError on 429 when input is open and freeProactive is active", () => {
    const s = setup({
      inputOpen: true,
      chatBaseUrl: GEMINI_URL,
      proactiveEnabled: true,
      scheduleEnabled: true,
    });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.surfaces.showInputError).toHaveBeenCalledExactlyOnceWith(
      "Usage limit reached · try again later",
      { label: "Stop starting conversations", onClick: expect.any(Function) },
    );
    expect(s.turnNotice.show).not.toHaveBeenCalled();
    const action = s.surfaces.showInputError.mock.calls[0]![1];
    action.onClick();
    expect(s.proactiveSettings.get().enabled).toBe(false);
    expect(s.scheduleSettings.get().enabled).toBe(false);
  });
});
