/** Tests for src/renderer/tool-panels/sequence.ts — clip choreography commands from presentations and motion events. */

import { describe, expect, it } from "vitest";
import type { ResolvedMotion } from "../motion/playback/motion-controller";
import type { MotionChangeEvent } from "../motion/playback/motion-playback";
import type { ToolPanelsPresentation } from "./presentation";
import { createToolPanelSequence } from "./sequence";

function motionOf(id: string, kind: ResolvedMotion["kind"]): ResolvedMotion {
  return {
    id,
    vrma_path: `/motions/${id}.vrma`,
    loop: kind !== "oneshot",
    cycle: false,
    pingpong: false,
    loop_reps: 0,
    speed: 1,
    fade_ms: 200,
    kind,
    priority: kind === "ambient" ? 0 : kind === "state" ? 50 : 70,
    interrupt_policy: "replace",
    root_lock_y: false,
    root_keep_xz: false,
    grounded: true,
    mirror: false,
    transient: false,
  };
}

function present(overrides: Partial<ToolPanelsPresentation> = {}): ToolPanelsPresentation {
  return {
    kinds: ["terminal"],
    held: "terminal",
    reducedMotion: false,
    hand: "right",
    puzzle: "none",
    lookAtListener: false,
    ...overrides,
  };
}

describe("createToolPanelSequence", () => {
  it("a held kind pulls, then taps when the pull finishes", () => {
    const seq = createToolPanelSequence();

    const onPresent = seq.setPresentation(present());
    const onPullEnd = seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    expect([onPresent, onPullEnd]).toEqual([
      [{ type: "play", id: "tool_pull", fadeMs: 500 }],
      [{ type: "play", id: "tool_tap", fadeMs: 80 }],
    ]);
  });

  it("presenting the same held kind again while tapping keeps tapping with no command", () => {
    const seq = createToolPanelSequence();

    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });
    const onRepeat = seq.setPresentation(present());

    expect(onRepeat).toEqual([]);
    expect(seq.state()).toEqual({
      phase: "tapping",
      inHand: "terminal",
      clip: "tool_tap",
      waitingForStable: false,
    });
  });

  it("switching to another held kind pushes the current panel, then pulls the new one", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    const onSwap = seq.setPresentation(present({ kinds: ["terminal", "web"], held: "web" }));
    const onPushEnd = seq.onMotionEvent({ type: "ended", id: "tool_push", reason: "finished" });

    expect([onSwap, onPushEnd]).toEqual([
      [{ type: "play", id: "tool_push", fadeMs: 80 }],
      [{ type: "play", id: "tool_pull", fadeMs: 200 }],
    ]);
  });

  it("clearing held to null pushes the panel in hand", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    const onRelease = seq.setPresentation(present({ held: null }));
    const onPushEnd = seq.onMotionEvent({ type: "ended", id: "tool_push", reason: "finished" });

    expect([onRelease, onPushEnd]).toEqual([[{ type: "play", id: "tool_push", fadeMs: 80 }], []]);
    expect(seq.state()).toEqual({
      phase: "idle",
      inHand: null,
      clip: null,
      waitingForStable: false,
    });
  });

  it("presentation null releases a tool clip in play at once, including mid-pull", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());

    const onNullMidPull = seq.setPresentation(null);

    expect(onNullMidPull).toEqual([{ type: "finish", id: "tool_pull", fadeMs: 300 }]);
    expect(seq.state()).toEqual({
      phase: "idle",
      inHand: null,
      clip: null,
      waitingForStable: false,
    });
  });

  it("a replaced tool clip returns the panel and retries pull on the next stable motion", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    const events: MotionChangeEvent[] = [
      { type: "ended", id: "tool_tap", reason: "replaced" },
      { type: "started", motion: motionOf("happy", "oneshot") },
      { type: "started", motion: motionOf("thinking", "state") },
    ];
    const outputs = events.map((ev) => seq.onMotionEvent(ev));

    expect(outputs).toEqual([
      [{ type: "returnPanel", kind: "terminal" }],
      [],
      [{ type: "play", id: "tool_pull", fadeMs: 500 }],
    ]);
  });

  it("a tapped panel crossfades into the puzzled loop when the call turns puzzled", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    const onPuzzled = seq.setPresentation(present({ puzzle: "puzzled" }));

    expect(onPuzzled).toEqual([{ type: "play", id: "tool_puzzled", fadeMs: 200 }]);
  });

  it("a pull that finishes while the call is puzzled starts the loop instead of the tap", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present({ puzzle: "puzzled" }));

    const onPullEnd = seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });

    expect(onPullEnd).toEqual([{ type: "play", id: "tool_puzzled", fadeMs: 80 }]);
  });

  it("a success holds the loop until the beat end, then plays tool_solved and taps again", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });
    seq.setPresentation(present({ puzzle: "puzzled" }));

    const onSolved = seq.setPresentation(present({ puzzle: "solved" }));
    const beforeEnd = seq.advance(45);
    const atEnd = seq.advance(47);
    const onSolvedEnd = seq.onMotionEvent({ type: "ended", id: "tool_solved", reason: "finished" });

    expect([onSolved, beforeEnd, atEnd, onSolvedEnd]).toEqual([
      [],
      [],
      [{ type: "play", id: "tool_solved", fadeMs: 200 }],
      [{ type: "play", id: "tool_tap", fadeMs: 80 }],
    ]);
  });

  it("a success pending across the wrap leaves at f216 with the short crossfade", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });
    seq.setPresentation(present({ puzzle: "puzzled" }));
    seq.setPresentation(present({ puzzle: "solved" }));

    const beforeWrap = seq.advance(214);
    const onWrap = seq.advance(50);

    expect([beforeWrap, onWrap]).toEqual([[], [{ type: "play", id: "tool_solved", fadeMs: 80 }]]);
  });

  it("a cut from the loop goes back to the tap with the loop's crossfade", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });
    seq.setPresentation(present({ puzzle: "puzzled" }));

    const onCut = seq.setPresentation(present({ puzzle: "none" }));

    expect(onCut).toEqual([{ type: "play", id: "tool_tap", fadeMs: 200 }]);
  });

  it("clearing the held kind from the loop pushes the panel with the loop's crossfade", () => {
    const seq = createToolPanelSequence();
    seq.setPresentation(present());
    seq.onMotionEvent({ type: "ended", id: "tool_pull", reason: "finished" });
    seq.setPresentation(present({ puzzle: "puzzled" }));

    const onRelease = seq.setPresentation(present({ held: null, puzzle: "puzzled" }));

    expect(onRelease).toEqual([{ type: "play", id: "tool_push", fadeMs: 200 }]);
  });

  it("reduced motion requests no clip and releases an active clip when turned on", () => {
    const seq = createToolPanelSequence();

    const onReducedStart = seq.setPresentation(present({ reducedMotion: true }));
    const onMotionEnabled = seq.setPresentation(present({ reducedMotion: false }));
    const onReducedAgain = seq.setPresentation(present({ reducedMotion: true }));

    expect([onReducedStart, onMotionEnabled, onReducedAgain]).toEqual([
      [],
      [{ type: "play", id: "tool_pull", fadeMs: 500 }],
      [
        { type: "finish", id: "tool_pull", fadeMs: 300 },
        { type: "returnPanel", kind: "terminal" },
      ],
    ]);
  });
});
