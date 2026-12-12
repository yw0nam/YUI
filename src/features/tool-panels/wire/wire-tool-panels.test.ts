import { describe, expect, it, vi } from "vitest";
import { createToolPanels } from "./wire-tool-panels";

describe("createToolPanels", () => {
  it("forwards a completed tool call to renderer.markToolPanelDone", () => {
    const setToolPanels = vi.fn();
    const markToolPanelDone = vi.fn();
    const setToolHidden = vi.fn();
    const panels = createToolPanels({
      renderer: { setToolPanels, markToolPanelDone },
      label: { setToolHidden },
      inTurnReactionFree: () => true,
    });

    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "running", panel: "web" });
    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "done", panel: "web" });

    expect(markToolPanelDone.mock.calls).toEqual([["web"]]);
    expect(setToolHidden.mock.calls).toEqual([[true]]);
    panels.dispose();
  });

  it("forwards both done and failed outcomes to renderer.markToolPanelOutcome", () => {
    const outcomes: unknown[][] = [];
    const panels = createToolPanels({
      renderer: {
        setToolPanels: vi.fn(),
        markToolPanelDone: vi.fn(),
        markToolPanelOutcome: (...args: unknown[]) => outcomes.push(args),
      } as never,
      label: { setToolHidden: vi.fn() },
      inTurnReactionFree: () => true,
    });

    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "running", panel: "web" });
    panels.activity({ turn: "stream:1", key: "tool:web_search", state: "failed", panel: "web" });

    expect(outcomes).toEqual([["web", "failed"]]);
    panels.dispose();
  });
});
