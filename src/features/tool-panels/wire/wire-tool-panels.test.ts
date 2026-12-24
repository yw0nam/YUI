import { describe, expect, it, vi } from "vitest";
import type { Posture } from "../../../contract";
import { createPanelState } from "../dispatcher/panel-state";
import { createToolPanels, wireToolPanels } from "./wire-tool-panels";

describe("createToolPanels", () => {
  it("forwards both done and failed outcomes to renderer.markToolPanelOutcome", () => {
    const outcomes: unknown[][] = [];
    const panels = createToolPanels({
      renderer: {
        setToolPanels: vi.fn(),
        markToolPanelOutcome: (...args: unknown[]) => outcomes.push(args),
      },
      label: { setToolHidden: vi.fn() },
      inTurnReactionFree: () => true,
    });

    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "running", panel: "web" });
    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "failed", panel: "web" });

    expect(outcomes).toEqual([["web", "failed"]]);
    panels.dispose();
  });
});

function wireFrom(posture: Posture) {
  const presented: Array<unknown> = [];
  const panels = createPanelState({
    present: (presentation) => presented.push(presentation),
    inTurnReactionFree: () => true,
    markOutcome: () => {},
  });
  let body = posture;
  let postureListener: ((next: Posture) => void) | null = null;
  wireToolPanels({
    panels,
    dispatcher: {
      getBodyState: () => ({ posture: body, since: 0 }),
      onPosture(listener) {
        postureListener = listener;
        return () => {};
      },
    },
    enabled: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    hand: { get: () => ({ hand: "right" }), subscribe: () => () => {} },
    register: () => {},
  });
  panels.activity({ turn: "stream:1", key: "tool:web_search", state: "running", panel: "web" });
  return {
    panels,
    shown: () => presented.map((presentation) => presentation !== null),
    posture(next: Posture) {
      body = next;
      postureListener?.(next);
    },
  };
}

describe("wireToolPanels", () => {
  it.each([
    ["standing", { state: "standing" }, true],
    ["sitting on a window", { state: "sitting" }, true],
    ["sitting in the armchair", { state: "sitting", seat: "armchair" }, false],
    ["peeking", { state: "peeking" }, false],
    ["dragging", { state: "dragging" }, false],
    ["walking", { state: "walking" }, false],
    ["climbing", { state: "climbing" }, false],
    ["falling", { state: "falling" }, false],
  ] as const)("shows panels when %s", (_name, posture, allowed) => {
    const h = wireFrom({ state: "standing" });
    expect(h.shown()).toEqual([true]);

    h.posture(posture);
    expect(h.shown()).toEqual(allowed ? [true] : [true, false]);

    h.posture({ state: "sitting" });
    expect(h.shown()).toEqual(allowed ? [true] : [true, false, true]);
    h.panels.dispose();
  });
});
