/** wire-main-only.test.ts — what main alone cleans up: a stored Focus whose break is over. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWindowActiveHours } from "../../features/active-hours";
import { createLogger } from "../../logger";
import { createActiveHoursSettings } from "../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../settings/active-hours/base-pace-settings";
import { createAgentSettings } from "../../settings/backend/agent-settings";
import { createFlagSettings, type PersistedStorage } from "../../settings/persisted-store";
import { createRestSettings, type RestRecord } from "../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../settings/settings-stores";
import { wireMainOnly } from "./wire-main-only";

const memoryStorage = <T>(): PersistedStorage<T> => {
  let saved: T | null = null;
  return {
    load: () => saved,
    save: (s) => {
      saved = s;
    },
  };
};

const at = (h: number, m: number) => new Date(2026, 10, 19, h, m).getTime();
const disposers: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  vi.useRealTimers();
});

it("clears a Focus whose break is over, at boot and when a break ends", () => {
  const restStorage = memoryStorage<RestRecord>();
  createRestSettings({ storage: restStorage }).start("focus_25", { now: at(10, 0) });
  vi.setSystemTime(at(10, 31));
  const restSettings = createRestSettings({ storage: restStorage });
  const activeHours = createWindowActiveHours({
    activeHoursSettings: createActiveHoursSettings({ storage: memoryStorage() }),
    basePaceSettings: createBasePaceSettings({ storage: memoryStorage() }),
    agentSettings: createAgentSettings({ storage: memoryStorage() }),
    proactiveGapSettings: createProactiveGapStore(memoryStorage()),
    restSettings,
  });
  disposers.push(activeHours.dispose);

  wireMainOnly({
    register: (dispose) => disposers.push(dispose),
    unifiedShown: { get: () => false, subscribe: () => () => {} },
    activeHours,
    restSettings,
    stepAside: { setPresentation: async () => {} },
    stepAsidePresentationsSettings: createFlagSettings(false),
    log: createLogger("test"),
  });
  const booted = restStorage.load();
  restSettings.start("focus_25");
  vi.advanceTimersByTime(29 * 60_000);
  const inBreak = restStorage.load()?.choice;
  vi.advanceTimersByTime(60_000);

  expect([booted, inBreak, restStorage.load()]).toEqual([{}, "focus_25", {}]);
});
