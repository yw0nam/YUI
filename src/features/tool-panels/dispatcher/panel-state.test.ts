import { describe, expect, it } from "vitest";
import type { ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { ToolPanelsPresentation } from "../../../renderer";
import { createPanelState } from "./panel-state";

function setup() {
  const presented: Array<ToolPanelsPresentation | null> = [];
  const state = createPanelState({ present: (presentation) => presented.push(presentation) });
  return { state, presented };
}

const at = (
  state: ToolActivity["state"],
  panel: ToolActivity["panel"],
  key = "tool:web_search",
  turn = "stream:1",
): ToolActivity => ({ turn, key, state, panel });

describe("panel state", () => {
  it("rings a call with no kind as the terminal panel until she speaks and the turn ends", () => {
    const { state, presented } = setup();

    state.activity(at("running", undefined));
    state.activity(at("done", undefined));
    state.speaking();
    state.turnOver("stream:1");

    expect(presented).toEqual([
      { kinds: ["terminal"], held: "terminal", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["terminal"], held: null, failed: [], reducedMotion: false, hand: "right" },
      null,
    ]);
  });

  it("uses the kind a call names", () => {
    const { state, presented } = setup();

    state.activity(at("running", "files", "id:c1"));

    expect(presented).toEqual([
      { kinds: ["files"], held: "files", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("raises nothing for her own acts and nothing for a lone done or failed", () => {
    const { state, presented } = setup();

    state.activity(at("running", "none", "id:c1"));
    state.activity(at("done", "none", "id:c1"));
    state.activity(at("done", "web", "tool:web_search"));
    state.activity(at("failed", "web", "tool:web_fetch"));
    state.activity(at("running", "terminal", "tool:terminal"));

    expect(presented).toEqual([
      { kinds: ["terminal"], held: "terminal", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("keeps the ring order and holds the newest kind", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("running", "terminal", "tool:terminal"));
    state.activity(at("done", "terminal", "tool:terminal"));

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      {
        kinds: ["web", "terminal"],
        held: "terminal",
        failed: [],
        reducedMotion: false,
        hand: "right",
      },
    ]);
  });

  it("holds a new call of the ring's kind after she speaks", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.speaking();
    state.activity(at("running", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: null, failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("marks a failed kind until that kind runs again", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: "web", failed: ["web"], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("ignores a done or failed of an older turn", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("running", "terminal", "tool:terminal", "stream:2"));
    state.activity(at("done", "web"));

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["terminal"], held: "terminal", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("hides the panels while she is not standing and keeps them for her return", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setStanding(false);
    state.setStanding(true);

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      null,
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("hides the panels while the switch is off and keeps them for its return", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setEnabled(false);
    state.setEnabled(true);

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      null,
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
    ]);
  });

  it("presents a reduced-motion change and no unchanged presentation", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setReducedMotion(true);
    state.setReducedMotion(true);
    state.activity(at("running", "web"));

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: "web", failed: [], reducedMotion: true, hand: "right" },
    ]);
  });

  it("presents her hand when it changes and nothing for the same hand", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setHand("left");
    state.setHand("left");

    expect(presented).toEqual([
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "right" },
      { kinds: ["web"], held: "web", failed: [], reducedMotion: false, hand: "left" },
    ]);
  });
});
