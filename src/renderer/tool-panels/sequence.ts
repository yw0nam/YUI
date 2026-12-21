/** Pure clip sequence state machine converging tool panels onto a presentation. */

import type { MotionChangeEvent } from "../motion/playback/motion-playback";
import { crossedFrame } from "./easing";
import {
  PUZZLED_BEAT_ENDS,
  PUZZLED_FRAMES,
  type ToolClipId,
  type ToolKind,
  type ToolPanelsPresentation,
} from "./presentation";

const XFADE_IDLE_PULL_MS = 500;
const XFADE_SWAP_PULL_MS = 200;
export const XFADE_CLIP_JOIN_MS = 80;
/** Tap into the loop, a mid-loop exit or cut, and the loop into the push. */
const XFADE_PUZZLED_MS = 200;
export const XFADE_RELEASE_MS = 300;

export type ToolPanelPhase = "idle" | "pulling" | "tapping" | "pushing" | "puzzled" | "solving";

export type SequenceCommand =
  | { type: "play"; id: ToolClipId; fadeMs: number }
  | { type: "finish"; id: ToolClipId; fadeMs?: number }
  | { type: "returnPanel"; kind: ToolKind };

export interface ToolPanelSequenceState {
  readonly phase: ToolPanelPhase;
  readonly inHand: ToolKind | null;
  readonly clip: ToolClipId | null;
  readonly waitingForStable: boolean;
}

export interface ToolPanelSequence {
  setPresentation(presentation: ToolPanelsPresentation | null): SequenceCommand[];
  advance(frame: number | null): SequenceCommand[];
  onMotionEvent(event: MotionChangeEvent): SequenceCommand[];
  onClipIgnored(): SequenceCommand[];
  reset(waitForStable?: boolean): void;
  state(): ToolPanelSequenceState;
}

export function createToolPanelSequence(): ToolPanelSequence {
  let presentation: ToolPanelsPresentation | null = null;
  let phase: ToolPanelPhase = "idle";
  let inHand: ToolKind | null = null;
  let clip: ToolClipId | null = null;
  let waitingForStable = false;
  let exitPending = false;
  // The loop's frame from the previous `advance`, −1 after a clip start or a null frame.
  let previousFrame = -1;

  /** The first beat end the loop's playhead crossed, f216 first on a wrap. */
  function crossedBeatEnd(previous: number, frame: number): number | null {
    const ends =
      frame < previous
        ? [PUZZLED_FRAMES, ...PUZZLED_BEAT_ENDS.filter((end) => end < PUZZLED_FRAMES)]
        : PUZZLED_BEAT_ENDS;
    for (const end of ends) {
      if (crossedFrame(previous, frame, end, PUZZLED_FRAMES)) return end;
    }
    return null;
  }

  function startPull(kind: ToolKind, fadeMs: number): SequenceCommand[] {
    phase = "pulling";
    inHand = kind;
    clip = "tool_pull";
    previousFrame = -1;
    return [{ type: "play", id: "tool_pull", fadeMs }];
  }

  function startTap(fadeMs = XFADE_CLIP_JOIN_MS): SequenceCommand[] {
    phase = "tapping";
    clip = "tool_tap";
    previousFrame = -1;
    exitPending = false;
    return [{ type: "play", id: "tool_tap", fadeMs }];
  }

  function startPuzzled(fadeMs: number): SequenceCommand[] {
    phase = "puzzled";
    clip = "tool_puzzled";
    previousFrame = -1;
    exitPending = false;
    return [{ type: "play", id: "tool_puzzled", fadeMs }];
  }

  function startPush(fadeMs: number): SequenceCommand[] {
    phase = "pushing";
    clip = "tool_push";
    previousFrame = -1;
    exitPending = false;
    return [{ type: "play", id: "tool_push", fadeMs }];
  }

  function abortToIdle(returnPanel: boolean): SequenceCommand[] {
    const commands: SequenceCommand[] = [];
    if (clip !== null) commands.push({ type: "finish", id: clip, fadeMs: XFADE_RELEASE_MS });
    if (returnPanel && inHand !== null) commands.push({ type: "returnPanel", kind: inHand });
    phase = "idle";
    inHand = null;
    clip = null;
    waitingForStable = false;
    exitPending = false;
    previousFrame = -1;
    return commands;
  }

  function dropInterrupted(): SequenceCommand[] {
    const dropped = inHand;
    phase = "idle";
    inHand = null;
    clip = null;
    waitingForStable = true;
    exitPending = false;
    previousFrame = -1;
    return dropped !== null ? [{ type: "returnPanel", kind: dropped }] : [];
  }

  function convergeIdle(pullFadeMs: number): SequenceCommand[] {
    if (!presentation || presentation.reducedMotion || waitingForStable) return [];
    if (presentation.held === null) return [];
    return startPull(presentation.held, pullFadeMs);
  }

  return {
    setPresentation(next) {
      presentation = next;
      if (next === null) return abortToIdle(false);
      if (next.reducedMotion) return abortToIdle(true);

      if (phase === "idle") return convergeIdle(XFADE_IDLE_PULL_MS);

      // Let an active pull finish so the arm never snaps mid-pull; pull's end converges on `presentation`.
      if (phase === "pulling") return [];

      // Let an active push finish; push's end converges on `presentation`.
      if (phase === "pushing") return [];

      // A held-kind change wins over a puzzle change: it pushes the panel the phase waits on.
      if (next.held !== inHand) {
        return startPush(phase === "puzzled" ? XFADE_PUZZLED_MS : XFADE_CLIP_JOIN_MS);
      }

      if (phase === "tapping") {
        return next.puzzle === "puzzled" ? startPuzzled(XFADE_PUZZLED_MS) : [];
      }

      // phase === "solving": the exit clip plays out on its own.
      if (phase === "solving") return [];

      // phase === "puzzled"
      if (next.puzzle === "solved") exitPending = true;
      else if (next.puzzle === "puzzled") exitPending = false;
      else return startTap(XFADE_PUZZLED_MS);
      return [];
    },

    advance(frame) {
      if (frame === null) {
        previousFrame = -1;
        return [];
      }
      const previous = previousFrame;
      previousFrame = frame;
      if (phase !== "puzzled" || !exitPending) return [];
      const boundary = crossedBeatEnd(previous, frame);
      if (boundary === null) return [];
      exitPending = false;
      phase = "solving";
      clip = "tool_solved";
      previousFrame = -1;
      return [
        {
          type: "play",
          id: "tool_solved",
          fadeMs: boundary === PUZZLED_FRAMES ? XFADE_CLIP_JOIN_MS : XFADE_PUZZLED_MS,
        },
      ];
    },

    onMotionEvent(event) {
      if (event.type === "ended") {
        if (clip === null || event.id !== clip) return [];
        if (event.reason === "replaced") return dropInterrupted();

        // event.reason === "finished"
        if (phase === "pulling" && event.id === "tool_pull") {
          if (!presentation || presentation.reducedMotion) return abortToIdle(false);
          if (presentation.held !== inHand) return startPush(XFADE_CLIP_JOIN_MS);
          if (presentation.puzzle === "puzzled") return startPuzzled(XFADE_CLIP_JOIN_MS);
          return startTap();
        }

        if (phase === "pushing" && event.id === "tool_push") {
          phase = "idle";
          inHand = null;
          clip = null;
          return convergeIdle(XFADE_SWAP_PULL_MS);
        }

        if (phase === "solving" && event.id === "tool_solved") {
          if (presentation?.held !== inHand) return startPush(XFADE_CLIP_JOIN_MS);
          if (presentation.puzzle === "puzzled") return startPuzzled(XFADE_CLIP_JOIN_MS);
          return startTap();
        }

        return [];
      }

      // event.type === "started"
      if (waitingForStable && (event.motion.kind === "ambient" || event.motion.kind === "state")) {
        waitingForStable = false;
        if (phase === "idle") return convergeIdle(XFADE_IDLE_PULL_MS);
      }
      return [];
    },

    onClipIgnored() {
      if (clip === null) return [];
      return dropInterrupted();
    },

    reset(waitForStable = false) {
      phase = "idle";
      inHand = null;
      clip = null;
      waitingForStable = waitForStable;
      exitPending = false;
      previousFrame = -1;
    },

    state() {
      return { phase, inHand, clip, waitingForStable };
    },
  };
}
