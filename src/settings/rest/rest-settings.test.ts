/** rest-settings.test.ts — the stored Rest record: what one window starts or ends, a sibling reads. */

import { describe, expect, it } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import type { RestChoice } from "./rest-choices";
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

  it("a Focus keeps its goal, trimmed and cut to 120 characters; a blank goal and a Rest keep none", () => {
    const storedGoal = (choice: RestChoice, goal: string) => {
      const storage = sharedStorage();
      createRestSettings({ storage }).start(choice, { goal, now: T0 });
      return createRestSettings({ storage }).get(T0)?.goal;
    };

    expect([
      storedGoal("focus_25", "  write the report "),
      storedGoal("focus_25", "a".repeat(130)),
      storedGoal("focus_25", `${"a".repeat(119)}\u{1F3AF}b`),
      storedGoal("focus_25", "   "),
      storedGoal("hour", "write the report"),
    ]).toEqual([
      "write the report",
      "a".repeat(120),
      `${"a".repeat(119)}\u{1F3AF}`,
      undefined,
      undefined,
    ]);
  });

  it("a Focus ended after a minute leaves a break with its goal, and one ended at 30 s leaves none", () => {
    const breakAfter = (elapsed: number) => {
      const store = createRestSettings({ storage: sharedStorage() });
      store.start("focus_25", { goal: "write the report", now: T0 });
      store.end(T0 + elapsed);
      return store.focusBreak(T0 + elapsed);
    };

    expect([breakAfter(MIN), breakAfter(30_000)]).toEqual([
      {
        choice: "focus_25",
        goal: "write the report",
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
