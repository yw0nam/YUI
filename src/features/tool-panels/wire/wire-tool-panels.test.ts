import { describe, expect, it, vi } from "vitest";
import { createToolPanels } from "./wire-tool-panels";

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
