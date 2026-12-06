import { describe, expect, it, vi } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { createFlagSettings } from "../../../settings/persisted-store";
import { createRelationsStore } from "../../../settings/relations/relations-store";
import { wireRelationShift } from "./wire-relation-shift";

const env = (eventName: string): BusEnvelope => ({
  source: "relation_source",
  event_name: eventName,
  ts: 1,
});

describe("wireRelationShift", () => {
  it("withdraws and stages only once attached", async () => {
    const relations = createRelationsStore();
    relations.set("user", 1, "set by the user", 1);
    const relationsSwitch = createFlagSettings(true);
    const relationShift = wireRelationShift({
      bus: { push: vi.fn() },
      relationsStore: relations,
      relationsSwitch,
      withdrawWaiting: vi.fn(),
      replacing: () => false,
      onRelationPreview: () => () => {},
      register: () => {},
    });

    // With no staging attached the shown attitude moves at once.
    relations.set("user", 4, "Kept our plans", 2);
    expect(relationShift.shown()).toBe("warm");

    const withdraw = vi.fn();
    let endPlay: (() => void) | undefined;
    const play = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          endPlay = resolve;
        }),
    );
    relationShift.setWithdrawWaiting(withdraw);
    relationShift.setStaging({ play });

    relations.set("user", 13, "Helped me again", 3);
    expect(play).toHaveBeenCalledExactlyOnceWith({ from: "warm", to: "close", steps: 1 });
    expect(relationShift.shown()).toBe("warm");

    endPlay?.();
    await Promise.resolve();
    expect(relationShift.shown()).toBe("close");

    relationsSwitch.setEnabled(false);
    expect(withdraw).toHaveBeenCalledOnce();
    const matches = withdraw.mock.calls[0]![0] as (envelope: BusEnvelope) => boolean;
    expect(matches(env("relation.shift"))).toBe(true);
    expect(matches(env("schedule.due"))).toBe(false);
  });
});
