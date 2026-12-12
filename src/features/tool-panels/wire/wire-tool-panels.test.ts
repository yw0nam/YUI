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
});
