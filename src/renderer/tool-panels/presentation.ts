/** Presentation contract, render layer, and clip timing constants for tool panels. */

/** What a tool panel stands for. */
export type ToolKind = "web" | "terminal" | "files";

/** What the tool panels show. The slice decides it; the renderer performs it. */
export interface ToolPanelsPresentation {
  /** Kinds on the ring, in the order they joined. */
  kinds: readonly ToolKind[];
  /** The kind she works on: in her hand, or marked under reduced motion. */
  held: ToolKind | null;
  /** A call of the held kind runs. */
  tapping: boolean;
  /** Kinds whose last call failed. */
  failed: readonly ToolKind[];
  reducedMotion: boolean;
}

/** Three.js layer holding tool panels and the ring line; disabled during alpha hit-test grabs. */
export const TOOL_PANELS_LAYER = 1;

/** Authored tool-panel clip ids in configs/motions.json. */
export type ToolClipId = "tool_pull" | "tool_tap" | "tool_push";

/** Authored frame rate of tool_pull, tool_tap and tool_push (measured from the shipped VRMAs). */
export const CLIP_FPS = 30;
/** Pull clip length: 1.1667 s at 30 fps. */
export const PULL_FRAMES = 35;
/** Frame of tool_pull where the sliding panel arrives at her side hand. */
export const PULL_SIDE_FRAME = 14;
/** Frame of tool_pull where the panel finishes moving in front of her. */
export const PULL_FRONT_FRAME = 25;
/** Tap clip length: 3.6 s at 30 fps. */
export const TAP_FRAMES = 108;
/** Contact frames inside tool_tap where the fingertip touches the panel. */
export const TAP_CONTACT_FRAMES = [14, 36, 61, 87] as const;
/** Push clip length: 1.4 s at 30 fps. */
export const PUSH_FRAMES = 42;
/** Frame of tool_push where the hand begins pushing the panel toward her side. */
export const PUSH_DRAG_START_FRAME = 7;
/** Frame of tool_push where the panel detaches to return along the ring. */
export const PUSH_RELEASE_FRAME = 19;
