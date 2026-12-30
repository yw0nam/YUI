import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolKind } from "../../../contract";
import type { ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { ToolPanelOutcome, ToolPanelsPresentation } from "../../../renderer";
import { createPanelState } from "./panel-state";

function setup(inTurnReactionFree: () => boolean = () => true) {
  const presented: Array<ToolPanelsPresentation | null> = [];
  const outcomes: Array<[ToolKind, ToolPanelOutcome]> = [];
  const deps = {
    present: (presentation: ToolPanelsPresentation | null) => presented.push(presentation),
    inTurnReactionFree,
    markOutcome: (kind: ToolKind, outcome: ToolPanelOutcome) => outcomes.push([kind, outcome]),
  };
  const state = createPanelState(deps);
  return { state, presented, outcomes };
}

const at = (
  state: ToolActivity["state"],
  panel: ToolActivity["panel"],
  key = "tool:web_search",
  turn = "stream:1",
): ToolActivity => ({ turn, key, state, panel });

describe("panel state", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rings a call with no kind as the terminal panel, keeps it through speech and drops it with the turn", () => {
    const { state, presented } = setup();

    state.activity(at("running", undefined));
    state.activity(at("done", undefined));
    state.speechOwed(true);
    state.speechOwed(false);
    state.turnOver("stream:1");

    expect(presented).toEqual([
      {
        kinds: ["terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: true,
      },
      {
        kinds: ["terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      null,
    ]);
  });

  it("uses the kind a call names", () => {
    const { state, presented } = setup();

    state.activity(at("running", "files", "id:c1"));

    expect(presented).toEqual([
      {
        kinds: ["files"],
        held: "files",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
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
      {
        kinds: ["terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("keeps the ring order and holds the newest kind", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("running", "terminal", "tool:terminal"));
    state.activity(at("done", "terminal", "tool:terminal"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web", "terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("keeps holding the ring's kind while her speech is owed, and a new call of it changes nothing", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.speechOwed(true);
    state.activity(at("running", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: true,
      },
    ]);
  });

  it("pushes the held panel back and keeps the ring while speech is owed, then fades it and rings a new turn", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.speechOwed(true);
    state.turnOver("stream:1");
    expect(presented.at(-1)).toEqual({
      kinds: ["web"],
      held: null,
      reducedMotion: false,
      hand: "right",
      puzzle: "none",
      lookAtListener: true,
    });

    state.speechOwed(false);
    expect(presented.at(-1)).toBeNull();

    state.activity(at("running", "terminal", "tool:terminal", "stream:2"));
    expect(presented.at(-1)).toEqual({
      kinds: ["terminal"],
      held: "terminal",
      reducedMotion: false,
      hand: "right",
      puzzle: "none",
      lookAtListener: false,
    });
  });

  it("ignores a done or failed of an older turn", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("running", "terminal", "tool:terminal", "stream:2"));
    state.activity(at("done", "web"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["terminal"],
        held: "terminal",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("hides the panels while she is not standing and keeps them for her return", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setPostureAllows(false);
    state.setPostureAllows(true);

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("hides the panels while the switch is off and keeps them for its return", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setEnabled(false);
    state.setEnabled(true);

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("presents a reduced-motion change and no unchanged presentation", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setReducedMotion(true);
    state.setReducedMotion(true);
    state.activity(at("running", "web"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: true,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("presents her hand when it changes and nothing for the same hand", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setHand("left");
    state.setHand("left");

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "left",
        puzzle: "none",
        lookAtListener: false,
      },
    ]);
  });

  it("reports active only while panels show, hidden and ended both count as inactive", () => {
    const { state } = setup();
    const seen: boolean[] = [state.isActive()];
    state.activity(at("running", "web"));
    seen.push(state.isActive());
    state.setEnabled(false);
    seen.push(state.isActive());
    state.setEnabled(true);
    state.setPostureAllows(false);
    seen.push(state.isActive());
    state.setPostureAllows(true);
    state.activity(at("done", "web"));
    state.speechOwed(true);
    state.turnOver("stream:1");
    seen.push(state.isActive());
    state.speechOwed(false);
    seen.push(state.isActive());
    state.activity(at("running", "terminal", "tool:terminal", "stream:2"));
    state.turnOver("stream:2");
    seen.push(state.isActive());

    expect(seen).toEqual([false, true, false, false, true, false, false]);
  });

  it("turns puzzled on a failed call of the held kind and solved on a later done call of it", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "web", "tool:web_fetch"));
    state.activity(at("done", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "puzzled",
        lookAtListener: false,
      },
      {
        kinds: ["web"],
        held: "web",
        reducedMotion: false,
        hand: "right",
        puzzle: "solved",
        lookAtListener: false,
      },
    ]);
  });

  it("turns puzzled when a held call runs 10 s and solved on its next success", () => {
    vi.useFakeTimers();
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    vi.advanceTimersByTime(9_999);
    expect(presented.map((p) => p?.puzzle ?? null)).toEqual(["none"]);

    vi.advanceTimersByTime(1);
    state.activity(at("done", "web"));
    expect(presented.map((p) => p?.puzzle ?? null)).toEqual(["none", "puzzled", "solved"]);
  });

  it("turns no failed or long call puzzled while she is not free for an in-turn reaction", () => {
    vi.useFakeTimers();
    const { state, presented } = setup(() => false);

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "web", "tool:web_fetch"));
    vi.advanceTimersByTime(10_000);

    expect(presented.map((p) => p?.puzzle)).toEqual(["none"]);
  });

  it("a disposed panel state turns no call puzzled", () => {
    vi.useFakeTimers();
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.dispose();
    vi.advanceTimersByTime(10_000);

    expect(presented.map((p) => p?.puzzle ?? null)).toEqual(["none"]);
  });

  it("turns none for a new turn of the same kind, never solved", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "web", "tool:web_search", "stream:2"));

    expect(presented.map((p) => p?.puzzle ?? null)).toEqual(["none", "puzzled", "none"]);
  });

  it("turns none for another kind, speech and leaving her feet, and a hidden failure never puzzles her", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "terminal", "tool:terminal"));
    state.activity(at("failed", "terminal", "tool:terminal"));
    state.speechOwed(true);
    state.activity(at("running", "web", "tool:web_fetch"));
    state.activity(at("failed", "web", "tool:web_fetch"));
    state.setPostureAllows(false);
    state.activity(at("running", "web", "tool:web_fetch_2"));
    state.activity(at("failed", "web", "tool:web_fetch_2"));
    state.setPostureAllows(true);

    expect(presented.map((p) => p?.puzzle ?? null)).toEqual([
      "none",
      "puzzled",
      "none",
      "puzzled",
      "none",
      "none",
      "puzzled",
      null,
      "none",
    ]);
  });

  it("reports each completion of a kind, repeated ones too, and skips them while panels are hidden", () => {
    const { state, outcomes } = setup();

    state.activity(at("running", "web", "id:c1"));
    state.activity(at("done", "web", "id:c1"));
    state.activity(at("running", "web", "id:c2"));
    state.activity(at("done", "web", "id:c2"));
    expect(outcomes).toEqual([
      ["web", "done"],
      ["web", "done"],
    ]);

    state.activity(at("running", "web", "id:c3"));
    state.setPostureAllows(false);
    state.activity(at("done", "web", "id:c3"));
    state.setPostureAllows(true);

    expect(outcomes).toHaveLength(2);
  });

  it("reports failed and done outcomes ephemerally while panels show, and emits nothing while hidden", () => {
    const { state, outcomes } = setup();

    state.activity(at("running", "web", "tool:web_search"));
    state.activity(at("failed", "web", "tool:web_search"));
    expect(outcomes).toEqual([["web", "failed"]]);

    state.activity(at("running", "web", "tool:web_fetch"));
    state.activity(at("running", "terminal", "tool:terminal"));
    state.activity(at("done", "web", "tool:web_fetch"));
    expect(outcomes).toEqual([
      ["web", "failed"],
      ["web", "done"],
    ]);

    state.setPostureAllows(false);
    state.activity(at("failed", "terminal", "tool:terminal"));
    expect(outcomes).toHaveLength(2);
    state.setPostureAllows(true);
    expect(outcomes).toHaveLength(2);
  });
});
