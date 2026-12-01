import { describe, expect, it, vi } from "vitest";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { RelationRecord } from "../../settings/relations/relations-store";
import { createRelationShift } from "./relation-shift";
import type { Shift } from "./shift-detector";

describe("relation shift", () => {
  it.each([
    {
      label: "a backend fall with an older by-hand log entry",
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
      value: 4,
      why: "set by the user",
      replacing: false,
      stage: { from: "neutral", to: "warm", steps: 1 },
      turns: [],
    },
    {
      label: "an RPC replacement with a backend log entry",
      value: 4,
      why: "Kept our plans",
      replacing: true,
      stage: { from: "neutral", to: "warm", steps: 1 },
      turns: [],
    },
  ])("stages $label and gives a turn only for a backend change", (row) => {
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

    expect(onShift.mock.calls).toEqual([[row.stage]]);
    expect(pushTurn.mock.calls).toEqual(row.turns.map((turn) => [turn]));
    expect(relationShift.shown()).toBe(row.stage.to);
    expect(onShown.mock.calls).toEqual([[row.stage.to]]);
  });
});
