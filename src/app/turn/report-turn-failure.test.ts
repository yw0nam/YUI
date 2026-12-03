import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../ui/i18n";
import { createTurnFailureReporter } from "./report-turn-failure";

function setup(opts: { inputOpen?: boolean; freeActive?: boolean } = {}) {
  const surfaces = {
    isInputOpen: () => opts.inputOpen ?? false,
    showInputError: vi.fn(),
  };
  const openSettings = vi.fn();
  const turnNotice = { show: vi.fn() };
  const showVoiceError = vi.fn();
  const freeProactive = {
    isActive: () => opts.freeActive ?? false,
    stop: vi.fn(),
  };
  const report = createTurnFailureReporter({
    surfaces,
    openSettings,
    turnNotice,
    showVoiceError,
    freeProactive,
  });
  return { surfaces, openSettings, turnNotice, showVoiceError, freeProactive, report };
}

describe("createTurnFailureReporter — 429 rate limit", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => setLocale("en"));

  it("posts Stop starting conversations with wrap: true on 429 notice when freeProactive is active", () => {
    const s = setup({ inputOpen: false, freeActive: true });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Usage limit reached · try again later",
      action: { label: "Stop starting conversations", onClick: expect.any(Function) },
      wrap: true,
    });
    const notice = s.turnNotice.show.mock.calls[0]![0];
    notice.action.onClick();
    expect(s.freeProactive.stop).toHaveBeenCalledOnce();
    expect(s.openSettings).not.toHaveBeenCalled();
  });

  it("passes wrap: false and action: undefined on 429 notice when freeProactive is inactive", () => {
    const s = setup({ inputOpen: false, freeActive: false });

    s.report("network_drop", "voice", { status: 429, message: "quota exceeded" });

    expect(s.turnNotice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Usage limit reached · try again later",
      action: undefined,
      wrap: false,
    });
    expect(s.showVoiceError).toHaveBeenCalledExactlyOnceWith(
      "network_drop",
      "Usage limit reached · try again later",
    );
  });

  it("routes Stop starting conversations to showInputError on 429 when input is open and freeProactive is active", () => {
    const s = setup({ inputOpen: true, freeActive: true });

    s.report("network_drop", "text", { status: 429, message: "quota exceeded" });

    expect(s.surfaces.showInputError).toHaveBeenCalledExactlyOnceWith(
      "Usage limit reached · try again later",
      { label: "Stop starting conversations", onClick: expect.any(Function) },
    );
    expect(s.turnNotice.show).not.toHaveBeenCalled();
    const action = s.surfaces.showInputError.mock.calls[0]![1];
    action.onClick();
    expect(s.freeProactive.stop).toHaveBeenCalledOnce();
  });
});
