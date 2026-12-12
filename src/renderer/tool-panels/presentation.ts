/** Presentation contract, render layer, and clip timing constants for tool panels. */

import type { ToolKind } from "../../contract";

export type { ToolKind };

/** The hand she works tool panels with. */
export type Hand = "right" | "left";

/** What the tool panels show; the feature slice decides it and the renderer performs it. */
export interface ToolPanelsPresentation {
  /** Kinds on the ring, in the order they joined. */
  kinds: readonly ToolKind[];
  /** Kind she works on: in her hand, or marked under reduced motion. */
  held: ToolKind | null;
  /** Kinds whose last call failed. */
  failed: readonly ToolKind[];
  reducedMotion: boolean;
  /** Her dominant hand: the one that pulls, taps and pushes. */
  hand: Hand;
}

/** Three.js layer holding tool panels and the ring line, disabled during alpha hit-test grabs. */
export const TOOL_PANELS_LAYER = 1;

/** Authored tool-panel clip ids registered in configs/motions.json. */
export type ToolClipId = "tool_pull" | "tool_tap" | "tool_push";

/** Authored frame rate of the tool-panel clips. */
export const CLIP_FPS = 30;
/** Frame of tool_pull where the sliding panel arrives at her side hand. */
export const PULL_SIDE_FRAME = 14;
/** Frame of tool_pull where the panel finishes moving in front of her. */
export const PULL_FRONT_FRAME = 25;
/** Tap clip length in frames (3.6 s at 30 fps). */
export const TAP_FRAMES = 108;
/** Contact frames inside tool_tap where the fingertip touches the panel. */
export const TAP_CONTACT_FRAMES = [14, 36, 61, 87] as const;
/** Push clip length in frames (1.4 s at 30 fps). */
export const PUSH_FRAMES = 42;
/** Frame of tool_push where the hand begins pushing the panel toward her side. */
export const PUSH_DRAG_START_FRAME = 7;
/** Frame of tool_push where the panel detaches to return along the ring. */
export const PUSH_RELEASE_FRAME = 19;
