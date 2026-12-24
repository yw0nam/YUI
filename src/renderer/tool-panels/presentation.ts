/** Presentation contract, render layer, and clip timing constants for tool panels. */

import type { ToolKind } from "../../contract";

export type { ToolKind };

/** The hand she works tool panels with. */
export type Hand = "right" | "left";

/** Her puzzled reaction at the held kind's panel: puzzled after a failed or 10 s call of it, solved when one then succeeds. */
export type Puzzle = "none" | "puzzled" | "solved";

/** How a tool call ended: the mark that flashes on its panel. */
export type ToolPanelOutcome = "done" | "failed";

/** What the tool panels show; the feature slice decides it and the renderer performs it. */
export interface ToolPanelsPresentation {
  /** Kinds on the ring, in the order they joined. */
  kinds: readonly ToolKind[];
  /** Kind she works on: in her hand, or marked under reduced motion. */
  held: ToolKind | null;
  reducedMotion: boolean;
  /** Her dominant hand: the one that pulls, taps and pushes. */
  hand: Hand;
  /** Her puzzled reaction, which the renderer performs. */
  puzzle: Puzzle;
  /** She looks at the user: her speech is still owed. */
  lookAtListener: boolean;
}

/** Three.js layer holding tool panels and the ring line, disabled during alpha hit-test grabs. */
export const TOOL_PANELS_LAYER = 1;

/** Authored tool-panel clip ids registered in configs/motions.json. */
export type ToolClipId = "tool_pull" | "tool_tap" | "tool_push" | "tool_puzzled" | "tool_solved";

/** The seated twin of each tool clip: the same length and contact frames, so the frame constants hold for both. */
const SEATED_TWIN = {
  tool_pull: "tool_sit_pull",
  tool_tap: "tool_sit_tap",
  tool_push: "tool_sit_push",
  tool_puzzled: "tool_sit_puzzled",
  tool_solved: "tool_sit_solved",
} as const satisfies Record<ToolClipId, string>;

/** The seated tool clips, which a window seat lets through its pose hold. */
export const SEATED_TOOL_CLIP_IDS: ReadonlySet<string> = new Set(Object.values(SEATED_TWIN));

/** The motion id that plays `clip` while she sits or stands. */
export function playedClipId(clip: ToolClipId, seated: boolean): string {
  return seated ? SEATED_TWIN[clip] : clip;
}

/** The tool clip a seated twin stands for; any other motion id is itself. */
export function standingClipId(playedId: string): string {
  for (const [standing, seated] of Object.entries(SEATED_TWIN)) {
    if (seated === playedId) return standing;
  }
  return playedId;
}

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
/** Puzzled loop length in frames (7.2 s at 30 fps). */
export const PUZZLED_FRAMES = 216;
/** Frames where the puzzled loop's beats end; she leaves the loop at the first one she crosses. */
export const PUZZLED_BEAT_ENDS = [46, 96, 140, 216] as const;
/** Contact frames of the puzzled loop's opening taps. */
export const PUZZLED_TAP_CONTACT_FRAMES = [15, 33] as const;
/** Contact frames of the puzzled loop's five quick fingertip pokes. */
export const PUZZLED_POKE_CONTACT_FRAMES = [106, 112, 119, 125, 132] as const;
/** Frame of the puzzled loop where her "hm?" face goes on. */
export const PUZZLED_FACE_FRAME = 46;
/** The hand a reaction mark sits on: her free hand or the one holding the panel. */
export type MarkSide = "free" | "held";
/** Frames where the question mark shows, and the hand beside which it sits. */
export const PUZZLED_QUESTION_WINDOWS: readonly { from: number; to: number; side: MarkSide }[] = [
  { from: 55, to: 94, side: "free" },
  { from: 148, to: 195, side: "held" },
];
/** Solved clip length in frames (6.2 s at 30 fps). */
export const SOLVED_FRAMES = 186;
/** Contact frames of tool_solved's fast, sure taps. */
export const SOLVED_FAST_CONTACT_FRAMES = [47, 53, 59, 65, 71] as const;
/** Contact frames of tool_solved's three slow, firm taps. */
export const SOLVED_SLOW_CONTACT_FRAMES = [90, 107, 126] as const;
/** First frame of tool_solved where the light bulb shows. */
export const SOLVED_BULB_FROM = 8;
/** Hides here so its 160 ms fade ends by f38. */
export const SOLVED_BULB_HIDE = 33;
/** Frame of tool_solved where her satisfied face goes on. */
export const SOLVED_FACE_FRAME = 128;
