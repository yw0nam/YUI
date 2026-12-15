import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../ui/i18n";
import { createTurnFailureReporter } from "./report-turn-failure";

function setup(opts: { inputOpen?: boolean } = {}) {
  const surfaces = {
    isInputOpen: () => opts.inputOpen ?? false,
    showInputError: vi.fn(),
  };
  const openSettings = vi.fn();
  const turnNotice = { show: vi.fn() };
  const showVoiceError = vi.fn();
  const report = createTurnFailureReporter({
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
  });
  return {
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
    report,
  };
}

describe("createTurnFailureReporter — 429 rate limit", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => setLocale("en"));

  it("posts a 429 notice with no action", () => {
    const s = setup({ inputOpen: false });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Usage limit reached · try again later",
      action: undefined,
    });
    expect(s.showVoiceError).not.toHaveBeenCalled();
    expect(s.openSettings).not.toHaveBeenCalled();
  });

  it("routes a 429 to the inline input error with no action when input is open", () => {
    const s = setup({ inputOpen: true });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.surfaces.showInputError).toHaveBeenCalledExactlyOnceWith(
      "Usage limit reached · try again later",
      undefined,
    );
    expect(s.turnNotice.show).not.toHaveBeenCalled();
  });
});
