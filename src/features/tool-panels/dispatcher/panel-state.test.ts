import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolKind } from "../../../contract";
import type { ToolActivity } from "../../../dispatcher/turn/turn-feed";
import type { ToolPanelsPresentation } from "../../../renderer";
import { createPanelState } from "./panel-state";

function setup(inTurnReactionFree: () => boolean = () => true) {
  const presented: Array<ToolPanelsPresentation | null> = [];
  const done: ToolKind[] = [];
  const outcomes: Array<[unknown, unknown]> = [];
  const deps = {
    present: (presentation: ToolPanelsPresentation | null) => presented.push(presentation),
    inTurnReactionFree,
    markDone: (kind: ToolKind) => done.push(kind),
    markOutcome: (kind: unknown, outcome: unknown) => outcomes.push([kind, outcome]),
  };
  const state = createPanelState(deps as never);
  return { state, presented, done, outcomes };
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

  it("rings a call with no kind as the terminal panel until she speaks and the turn ends", () => {
    const { state, presented } = setup();

    state.activity(at("running", undefined));
    state.activity(at("done", undefined));
    state.speaking();
    state.turnOver("stream:1");

    expect(presented).toEqual([
      {
        kinds: ["terminal"],
        held: "terminal",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["terminal"],
        held: null,
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web", "terminal"],
        held: "terminal",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
    ]);
  });

  it("holds a new call of the ring's kind after she speaks", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.speaking();
    state.activity(at("running", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: null,
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
    ]);
  });

  it("marks a failed kind until that kind runs again", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.activity(at("failed", "web"));
    state.activity(at("running", "web", "tool:web_fetch"));

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: ["web"],
        reducedMotion: false,
        hand: "right",
        puzzle: "puzzled",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "puzzled",
      },
    ]);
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["terminal"],
        held: "terminal",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
    ]);
  });

  it("hides the panels while she is not standing and keeps them for her return", () => {
    const { state, presented } = setup();

    state.activity(at("running", "web"));
    state.setStanding(false);
    state.setStanding(true);

    expect(presented).toEqual([
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      null,
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: true,
        hand: "right",
        puzzle: "none",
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "left",
        puzzle: "none",
      },
    ]);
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
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "none",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: ["web"],
        reducedMotion: false,
        hand: "right",
        puzzle: "puzzled",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "puzzled",
      },
      {
        kinds: ["web"],
        held: "web",
        failed: [],
        reducedMotion: false,
        hand: "right",
        puzzle: "solved",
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

    expect(presented.map((p) => p && { puzzle: p.puzzle, failed: p.failed })).toEqual([
      { puzzle: "none", failed: [] },
      { puzzle: "none", failed: ["web"] },
      { puzzle: "none", failed: [] },
    ]);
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
    state.speaking();
    state.activity(at("running", "web", "tool:web_fetch"));
    state.activity(at("failed", "web", "tool:web_fetch"));
    state.setStanding(false);
    state.activity(at("running", "web", "tool:web_fetch_2"));
    state.activity(at("failed", "web", "tool:web_fetch_2"));
    state.setStanding(true);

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

  it("marks each successful completion on both the held panel and a ring panel without clearing an existing failure or marking failures", () => {
    const { state, presented, done } = setup();

    state.activity(at("running", "web", "id:c1"));
    state.activity(at("done", "web", "id:c1"));
    expect(done).toEqual(["web"]);

    state.activity(at("running", "web", "id:c2"));
    state.activity(at("running", "terminal", "id:c3"));
    state.activity(at("done", "web", "id:c2"));
    expect(done).toEqual(["web", "web"]);

    state.activity(at("running", "files", "id:f1"));
    state.activity(at("running", "files", "id:f2"));
    state.activity(at("failed", "files", "id:f1"));
    expect(done).toEqual(["web", "web"]);
    state.activity(at("done", "files", "id:f2"));

    expect(done).toEqual(["web", "web", "files"]);
    expect(presented.at(-1)?.failed).toEqual(["files"]);
  });

  it("reports repeated completions of the same kind and skips completions while panels are hidden", () => {
    const { state, done } = setup();

    state.activity(at("running", "web", "id:c1"));
    state.activity(at("done", "web", "id:c1"));
    state.activity(at("running", "web", "id:c2"));
    state.activity(at("done", "web", "id:c2"));
    expect(done).toEqual(["web", "web"]);

    state.activity(at("running", "web", "id:c3"));
    state.setStanding(false);
    state.activity(at("done", "web", "id:c3"));
    state.setStanding(true);

    expect(done).toEqual(["web", "web"]);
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

    state.setStanding(false);
    state.activity(at("failed", "terminal", "tool:terminal"));
    expect(outcomes).toHaveLength(2);
    state.setStanding(true);
    expect(outcomes).toHaveLength(2);
  });
});
