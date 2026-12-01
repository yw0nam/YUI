import { describe, expect, it, vi } from "vitest";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  createRelationsStore,
  type RelationRecord,
  type Relations,
} from "../../settings/relations/relations-store";
import { createRelationShift } from "./relation-shift";
import type { Shift } from "./shift-detector";

describe("relation shift", () => {
  it.each([
    {
      label: "a backend fall with an older by-hand log entry",
      shown: "cold",
      value: -4,
      why: "Forgot our plans",
      replacing: false,
      stage: { from: "neutral", to: "cold", steps: 1 },
      turns: [
        {
          source: "relation_source",
          event_name: "relation.shift",
          ts: 90,
          payload: { from: "neutral", to: "cold", direction: "fell" },
        },
      ],
    },
    {
      label: "a by-hand rise",
      shown: "neutral",
      value: 4,
      why: "set by the user",
      replacing: false,
      stage: null,
      turns: [],
    },
    {
      label: "an RPC replacement with a backend log entry",
      shown: "warm",
      value: 4,
      why: "Kept our plans",
      replacing: true,
      stage: { from: "neutral", to: "warm", steps: 1 },
      turns: [],
    },
  ])("applies the staging and turn rules for $label", (row) => {
    let user: RelationRecord = {
      value: 1,
      updated_at: 1,
      log: [{ at: 1, delta: 1, why: "set by the user" }],
    };
    const onShift = vi.fn<(shift: Shift) => void>();
    const pushTurn = vi.fn<EventBus["push"]>();
    const relationShift = createRelationShift({
      readUser: () => user,
      switchOn: () => true,
      replacing: () => row.replacing,
      onShift,
      pushTurn,
      now: () => 90,
    });
    const onShown = vi.fn();
    relationShift.subscribeShown(onShown);

    expect(relationShift.shown()).toBe("neutral");
    user = {
      value: row.value,
      updated_at: 2,
      log: [{ at: 2, delta: row.value - 1, why: row.why }, ...user.log],
    };
    relationShift.storeChanged();

    expect(onShift.mock.calls).toEqual(row.stage ? [[row.stage]] : []);
    expect(pushTurn.mock.calls).toEqual(row.turns.map((turn) => [turn]));
    expect(relationShift.shown()).toBe(row.shown);
    expect(onShown.mock.calls).toEqual(row.shown === "neutral" ? [] : [[row.shown]]);
  });

  it("keeps showing the previewed attitude through a write within the stored attitude", () => {
    const store = createRelationsStore();
    store.set("user", 1, "set by the user", 1);
    const onShown = vi.fn();
    const relationShift = createRelationShift({
      readUser: () => store.current().user,
      switchOn: () => true,
      replacing: () => false,
      pushTurn: vi.fn(),
    });
    store.subscribe(relationShift.storeChanged);
    relationShift.subscribeShown(onShown);

    relationShift.preview({ from: "neutral", to: "warm" } as never);
    store.set("user", 2, "set by the user", 2);

    expect(relationShift.shown()).toBe("warm");
    expect(onShown.mock.calls).toEqual([["warm"]]);

    relationShift.preview({ from: "warm", to: "warm" } as never);

    expect(relationShift.shown()).toBe("warm");
    expect(onShown.mock.calls).toEqual([["warm"]]);
  });

  it.each([
    ["before the first drag preview", 0, 13],
    ["between drag previews", 1, 13],
    ["after drag release", 3, 13],
    ["before a keyboard step's preview", 0, 4],
  ] as const)("shows and stages each crossing once with the commit %s", (_order, commitAt, value) => {
    const store = createRelationsStore();
    store.set("user", 3, "set by the user", 1);
    const onShift = vi.fn<(shift: Shift) => void>();
    const pushTurn = vi.fn<EventBus["push"]>();
    const relationShift = createRelationShift({
      readUser: () => store.current().user,
      switchOn: () => true,
      replacing: () => false,
      onShift,
      pushTurn,
    });
    const onShown = vi.fn();
    relationShift.subscribeShown(onShown);
    store.subscribe(relationShift.storeChanged);

    const previews =
      value === 4
        ? [
            { from: "neutral", to: "warm" },
            { from: "warm", to: "warm" },
          ]
        : [
            { from: "neutral", to: "warm" },
            { from: "warm", to: "close" },
            { from: "close", to: "close" },
          ];
    for (let i = 0; i <= previews.length; i++) {
      if (i === commitAt) store.set("user", value, "set by the user", 2);
      if (i < previews.length) relationShift.preview(previews[i] as never);
    }

    const rise = [{ from: "neutral", to: "warm", steps: 1 }];
    expect(onShift.mock.calls).toEqual(
      value === 4 ? [rise] : [rise, [{ from: "warm", to: "close", steps: 1 }]],
    );
    expect(onShown.mock.calls).toEqual(value === 4 ? [["warm"]] : [["warm"], ["close"]]);
    expect(pushTurn.mock.calls).toEqual([]);
  });

  it("shows the new attitude only when the latest staging ends", async () => {
    let user: RelationRecord = { value: 1, updated_at: 1, log: [] };
    const endings: (() => void)[] = [];
    const relationShift = createRelationShift({
      readUser: () => user,
      switchOn: () => true,
      replacing: () => false,
      onShift: () =>
        new Promise<void>((resolve) => {
          endings.push(resolve);
        }),
      pushTurn: vi.fn(),
    });
    const onShown = vi.fn();
    relationShift.subscribeShown(onShown);

    relationShift.preview({ from: "neutral", to: "warm" } as never);
    user = { value: 13, updated_at: 2, log: [{ at: 2, delta: 12, why: "set by the user" }] };
    relationShift.storeChanged();
    relationShift.preview({ from: "warm", to: "close" } as never);
    relationShift.preview({ from: "close", to: "close" } as never);

    expect(relationShift.shown()).toBe("neutral");
    endings[0]?.();
    await Promise.resolve();
    expect(relationShift.shown()).toBe("neutral");
    expect(onShown.mock.calls).toEqual([]);

    endings[1]?.();
    await Promise.resolve();
    expect(relationShift.shown()).toBe("close");
    expect(onShown.mock.calls).toEqual([["close"]]);
  });

  it("rebases on a switch-first reload and resumes shifts after the microtask", async () => {
    let stored: Relations = { user: { value: 1, updated_at: 1, log: [] } };
    const store = createRelationsStore({ storage: { load: () => stored, save: () => {} } });
    let enabled = true;
    const onShift = vi.fn<(shift: Shift) => void>();
    const pushTurn = vi.fn<EventBus["push"]>();
    const onShown = vi.fn();
    const relationShift = createRelationShift({
      readUser: () => store.current().user,
      switchOn: () => enabled,
      replacing: () => false,
      onShift,
      pushTurn,
      now: () => 90,
    });
    store.subscribe(relationShift.storeChanged);
    relationShift.subscribeShown(onShown);

    enabled = false;
    relationShift.switchChanged();
    store.set("user", -4, "Missed our plans", 2);
    relationShift.preview({ from: "cold", to: "close" } as never);

    stored = {
      user: { value: 4, updated_at: 3, log: [{ at: 3, delta: 8, why: "Kept our plans" }] },
    };
    enabled = true;
    relationShift.switchChanged();
    store.reloadFromStorage();

    expect(relationShift.shown()).toBeNull();
    await Promise.resolve();

    expect(onShift.mock.calls).toEqual([]);
    expect(pushTurn.mock.calls).toEqual([]);
    expect(onShown.mock.calls).toEqual([[null], ["warm"]]);
    expect(relationShift.shown()).toBe("warm");

    store.set("user", 12, "Helped me again", 4);

    expect(onShift.mock.calls).toEqual([[{ from: "warm", to: "close", steps: 1 }]]);
    expect(pushTurn.mock.calls).toEqual([
      [
        {
          source: "relation_source",
          event_name: "relation.shift",
          ts: 90,
          payload: { from: "warm", to: "close", direction: "rose" },
        },
      ],
    ]);
  });

  it("keeps a rating in memory after enabling Relations when saving failed", async () => {
    const store = createRelationsStore({
      storage: {
        load: () => ({ user: { value: 1, updated_at: 1, log: [] } }),
        save: () => {
          throw new Error("disk unavailable");
        },
      },
    });
    let enabled = false;
    const onShift = vi.fn<(shift: Shift) => void>();
    const pushTurn = vi.fn<EventBus["push"]>();
    const relationShift = createRelationShift({
      readUser: () => store.current().user,
      switchOn: () => enabled,
      replacing: () => false,
      onShift,
      pushTurn,
    });
    store.subscribe(relationShift.storeChanged);

    store.set("user", 4, "Kept our plans", 2);
    enabled = true;
    relationShift.switchChanged();
    await Promise.resolve();

    expect(relationShift.shown()).toBe("warm");
    expect(store.current().user?.value).toBe(4);
    expect(onShift.mock.calls).toEqual([]);
    expect(pushTurn.mock.calls).toEqual([]);
  });
});
