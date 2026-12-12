/** Pure clip sequence state machine converging tool panels onto a presentation. */

import type { MotionChangeEvent } from "../motion/playback/motion-playback";
import type { ToolClipId, ToolKind, ToolPanelsPresentation } from "./presentation";

const XFADE_IDLE_PULL_MS = 500;
const XFADE_SWAP_PULL_MS = 200;
const XFADE_CLIP_JOIN_MS = 80;
export const XFADE_RELEASE_MS = 300;

export type ToolPanelPhase = "idle" | "pulling" | "tapping" | "pushing";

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
  advance(previousFrame: number, frame: number): SequenceCommand[];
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

  function startPull(kind: ToolKind, fadeMs: number): SequenceCommand[] {
    phase = "pulling";
    inHand = kind;
    clip = "tool_pull";
    return [{ type: "play", id: "tool_pull", fadeMs }];
  }

  function startTap(): SequenceCommand[] {
    phase = "tapping";
    clip = "tool_tap";
    return [{ type: "play", id: "tool_tap", fadeMs: XFADE_CLIP_JOIN_MS }];
  }

  function startPush(fadeMs: number): SequenceCommand[] {
    phase = "pushing";
    clip = "tool_push";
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
    return commands;
  }

  function dropInterrupted(): SequenceCommand[] {
    const dropped = inHand;
    phase = "idle";
    inHand = null;
    clip = null;
    waitingForStable = true;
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

      // phase === "tapping"
      if (next.held !== inHand) return startPush(XFADE_CLIP_JOIN_MS);
      return [];
    },

    advance() {
      return [];
    },

    onMotionEvent(event) {
      if (event.type === "ended") {
        if (clip === null || event.id !== clip) return [];
        if (event.reason === "replaced") return dropInterrupted();

        // event.reason === "finished"
        if (phase === "pulling" && event.id === "tool_pull") {
          if (!presentation || presentation.reducedMotion) return abortToIdle(false);
          if (presentation.held === inHand) return startTap();
          return startPush(XFADE_CLIP_JOIN_MS);
        }

        if (phase === "pushing" && event.id === "tool_push") {
          phase = "idle";
          inHand = null;
          clip = null;
          return convergeIdle(XFADE_SWAP_PULL_MS);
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
    },

    state() {
      return { phase, inHand, clip, waitingForStable };
    },
  };
}
