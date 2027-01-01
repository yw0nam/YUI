/** noticing-timing-settings.test.ts — the five noticing times: ranges, display units, defaults and stale writes. */

import { describe, expect, it } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import {
  createNoticingTimingSettings,
  type NoticingTiming,
  type NoticingTimingField,
  noticingTiming,
} from "./noticing-timing-settings";

function memoryStorage(): PersistedStorage<NoticingTiming> {
  let saved: NoticingTiming | null = null;
  return {
    load: () => saved,
    save: (value) => {
      saved = value;
    },
  };
}

describe("noticingTimingSettings", () => {
  it.each([
    ["picture_interval_ms", 10 * 60_000, 10 * 60_000, 10 * 60_000],
    ["settle_ms", 30_000, 30_000, 30_000],
    ["away_ms", 2 * 60_000, 2 * 60_000, 2 * 60_000],
    ["break_wait_ms", 30 * 60_000, 30 * 60_000, 30 * 60_000],
    ["response_timeout_ms", 5_000, 5_000, 5_000],
    ["picture_interval_ms", 0, 0, 180_000],
    ["settle_ms", 0, 0, 20_000],
    ["away_ms", 0, 0, 300_000],
    ["break_wait_ms", 0, 0, 1_800_000],
    ["response_timeout_ms", 0, 0, 8_000],
    ["picture_interval_ms", 61 * 60_000, 0, 180_000],
    ["settle_ms", 601_000, 0, 20_000],
    ["away_ms", 61 * 60_000, 0, 300_000],
    ["break_wait_ms", 241 * 60_000, 0, 1_800_000],
    ["response_timeout_ms", 31_000, 0, 8_000],
    ["picture_interval_ms", 90_000, 0, 180_000],
    ["settle_ms", 5_500, 0, 20_000],
    ["away_ms", 90_000, 0, 300_000],
    ["break_wait_ms", 90_000, 0, 1_800_000],
    ["response_timeout_ms", 3_500, 0, 8_000],
    ["settle_ms", 4_000, 0, 20_000],
    ["response_timeout_ms", 2_000, 0, 8_000],
  ] as const)("%s accepts %d, stores %d and reads %d", (field, value, stored, effective) => {
    const store = createNoticingTimingSettings();
    store.set({ [field]: value } as Partial<NoticingTiming>);

    expect(store.get()[field as NoticingTimingField]).toBe(stored);
    expect(noticingTiming(store.get())[field as NoticingTimingField]).toBe(effective);
  });

  it("keeps both changes when two stores on one storage edit different fields", () => {
    const storage = memoryStorage();
    const first = createNoticingTimingSettings({ storage });
    const second = createNoticingTimingSettings({ storage });

    first.set({ picture_interval_ms: 10 * 60_000 });
    second.set({ settle_ms: 30_000 });
    first.set({ away_ms: 2 * 60_000 });

    expect(second.get()).toEqual({
      picture_interval_ms: 10 * 60_000,
      settle_ms: 30_000,
      away_ms: 0,
      break_wait_ms: 0,
      response_timeout_ms: 0,
    });
    second.reloadFromStorage();
    expect(second.get()).toEqual({
      picture_interval_ms: 10 * 60_000,
      settle_ms: 30_000,
      away_ms: 2 * 60_000,
      break_wait_ms: 0,
      response_timeout_ms: 0,
    });
  });
});
