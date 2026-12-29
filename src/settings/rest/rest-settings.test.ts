/** rest-settings.test.ts — the stored Rest record: what one window starts or ends, a sibling reads. */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import { createRestSettings, type RestRecord } from "./rest-settings";

function sharedStorage(initial: unknown = null): PersistedStorage<RestRecord> {
  let saved: unknown = initial;
  return {
    load: () => saved as RestRecord | null,
    save: (s) => {
      saved = JSON.parse(JSON.stringify(s));
    },
  };
}

const T0 = 1_800_000_000_000;
const MIN = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

describe("createRestSettings", () => {
  it("End now in one window clears Rest in a second window on its reload", () => {
    const storage = sharedStorage();
    const a = createRestSettings({ storage });
    const b = createRestSettings({ storage });
    a.start("morning", { now: T0 });
    b.reloadFromStorage();
    const running = b.get(T0);

    a.end();
    b.reloadFromStorage();

    expect([running?.choice, b.get(T0)]).toEqual(["morning", null]);
  });

  it("reads an expired record as null and leaves it stored", () => {
    const storage = sharedStorage();
    const store = createRestSettings({ storage });
    store.start("hour", { now: T0 });

    expect([store.get(T0 + 3_599_999)?.choice, store.get(T0 + 3_600_000)]).toEqual(["hour", null]);
    expect(storage.load()).toEqual({ choice: "hour", startedAt: T0, endsAt: T0 + 3_600_000 });
  });

  it("a Focus ended after a minute leaves a break, and one ended at 30 s leaves none", () => {
    const breakAfter = (elapsed: number) => {
      const store = createRestSettings({ storage: sharedStorage() });
      store.start("focus_25", { now: T0 });
      store.end(T0 + elapsed);
      return store.focusBreak(T0 + elapsed);
    };

    expect([breakAfter(MIN), breakAfter(30_000)]).toEqual([
      {
        choice: "focus_25",
        focusStartedAt: T0,
        endsAt: T0 + 6 * MIN,
      },
      null,
    ]);
  });

  it("End now in a window with an old copy ends the Focus another window started since", () => {
    const storage = sharedStorage();
    const stale = createRestSettings({ storage });
    const other = createRestSettings({ storage });
    stale.start("focus_25", { now: T0 });
    other.start("focus_50", { now: T0 + 10 * MIN });

    stale.end(T0 + 12 * MIN);

    expect(storage.load()).toEqual({
      choice: "focus_50",
      startedAt: T0 + 10 * MIN,
      endsAt: T0 + 12 * MIN,
    });
  });

  it("a finished Focus 50 leaves a break from its end until ten minutes later", () => {
    const store = createRestSettings({ storage: sharedStorage() });
    store.start("focus_50", { now: T0 });
    const ends = [50 * MIN - 1, 50 * MIN, 60 * MIN - 1, 60 * MIN].map(
      (elapsed) => store.focusBreak(T0 + elapsed)?.endsAt,
    );

    expect(ends).toEqual([undefined, T0 + 60 * MIN, T0 + 60 * MIN, undefined]);
  });

  it("a voice turned off in one Focus is on again in the next", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const store = createRestSettings({ storage: sharedStorage() });
    store.start("focus_25", { now: T0 });
    store.setVoiceOff(true);
    const first = store.get(T0)?.voiceOff;

    store.start("focus_50", { now: T0 + 30 * MIN });

    expect([first, store.get(T0 + 30 * MIN)?.voiceOff]).toEqual([true, undefined]);
  });

  it("setVoiceOff changes nothing in a plain Rest", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const storage = sharedStorage();
    const store = createRestSettings({ storage });
    store.start("hour", { now: T0 });
    const rest = { choice: "hour", startedAt: T0, endsAt: T0 + 60 * MIN };

    store.setVoiceOff(true);

    expect([store.get(T0), storage.load()]).toEqual([rest, rest]);
  });

  it("clearEnded removes a Focus past its break and keeps one another window just started", () => {
    const storage = sharedStorage();
    const main = createRestSettings({ storage });
    const other = createRestSettings({ storage });
    const over = T0 + 30 * MIN;
    main.start("focus_25", { now: T0 });
    main.clearEnded(over - 1);
    const inBreak = storage.load()?.choice;
    main.clearEnded(over);
    const cleared = storage.load();

    main.start("focus_25", { now: T0 });
    other.start("focus_50", { now: over });
    main.clearEnded(over);

    expect([inBreak, cleared, storage.load()?.choice, main.get(over)?.choice]).toEqual([
      "focus_25",
      {},
      "focus_50",
      "focus_50",
    ]);
  });
});
