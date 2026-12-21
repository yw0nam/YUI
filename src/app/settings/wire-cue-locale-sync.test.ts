import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../ui/i18n";
import { wireCueLocaleSync } from "./wire-cue-locale-sync";

describe("wireCueLocaleSync", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    setLocale("en");
  });

  it("syncs both cue stores to the current locale at wiring time and on each change", () => {
    const proactiveSettings = { syncLocale: vi.fn() };
    const scheduleSettings = { syncLocale: vi.fn() };
    const dispose = wireCueLocaleSync({ proactiveSettings, scheduleSettings });

    expect(proactiveSettings.syncLocale).toHaveBeenCalledWith("en");
    expect(scheduleSettings.syncLocale).toHaveBeenCalledWith("en");

    setLocale("ja");

    expect(proactiveSettings.syncLocale).toHaveBeenLastCalledWith("ja");
    expect(scheduleSettings.syncLocale).toHaveBeenLastCalledWith("ja");
    expect(proactiveSettings.syncLocale).toHaveBeenCalledTimes(2);
    expect(scheduleSettings.syncLocale).toHaveBeenCalledTimes(2);
    dispose();
    setLocale("ko");
    expect(proactiveSettings.syncLocale).toHaveBeenCalledTimes(2);
    expect(scheduleSettings.syncLocale).toHaveBeenCalledTimes(2);
  });
});
