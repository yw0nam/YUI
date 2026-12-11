/** Pure clip sequence state machine converging tool panels onto a presentation. */

import type { MotionChangeEvent } from "../motion/playback/motion-playback";
import type { ToolClipId, ToolKind, ToolPanelsPresentation } from "./presentation";

export type ToolPanelPhase = "idle" | "pulling" | "tapping" | "holding" | "pushing";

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
  onMotionEvent(event: MotionChangeEvent): SequenceCommand[];
  onTapContact(): SequenceCommand[];
  onClipIgnored(): SequenceCommand[];
  reset(waitForStable?: boolean): void;
  state(): ToolPanelSequenceState;
}

export function createToolPanelSequence(): ToolPanelSequence {
  return {
    setPresentation: () => [],
    onMotionEvent: () => [],
    onTapContact: () => [],
    onClipIgnored: () => [],
    reset: () => {},
    state: () => ({ phase: "idle", inHand: null, clip: null, waitingForStable: false }),
  };
}
