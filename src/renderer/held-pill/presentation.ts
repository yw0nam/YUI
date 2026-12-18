/** Presentation contract, clip ids, beat frames, and placement constants for the held Quit pill. */

/** Screen bounds of the held pill in her pet window's mount CSS px. */
export interface HeldPillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the held pill shows; the feature slice chooses the phase and labels, and the renderer performs it. */
export interface HeldPillPresentation {
  phase: "take" | "return";
  /** Mirrors the clip and pill roll for a right-side column; ignored on phase "return", which keeps the active take's mirror. */
  mirror: boolean;
  label: string;
  heldLabel: string;
}

/** Lifecycle beats reported by the held pill participant back to its feature owner. */
export type HeldPillBeat = "contact" | "at_chest" | "release" | "done" | "dropped";

/** Event emitted on each beat; contact, at_chest and release always carry screen bounds. */
export type HeldPillEvent =
  | { beat: "contact" | "at_chest" | "release"; rect: HeldPillRect }
  | { beat: "done" | "dropped"; rect: null };

/** Registered clip id played while she takes and holds the Quit pill. */
export const QUIT_TAKE_CLIP_ID = "quit_take";
/** Registered clip id played while she returns the Quit pill to the menu. */
export const QUIT_RETURN_CLIP_ID = "quit_return";
/** Registered clip ids that a caller must preload through preloadMotion before starting a take. */
export const HELD_PILL_CLIP_IDS = [QUIT_TAKE_CLIP_ID, QUIT_RETURN_CLIP_ID] as const;
/** Registered clip ids owned by the held pill participant. */
export type QuitClipId = (typeof HELD_PILL_CLIP_IDS)[number];

/** Frame of quit_take (at 30 fps) where her hands meet the pill. */
export const QUIT_TAKE_CONTACT_FRAME = 33;
/** Frame of quit_take (at 30 fps) where the pill settles against her chest. */
export const QUIT_TAKE_AT_CHEST_FRAME = 56;
/** Frame of quit_return (at 30 fps) where she releases the pill back to the slot. */
export const QUIT_RETURN_RELEASE_FRAME = 34;

/** Duration (s) of the menu-to-scene hand-over hold and phase-change pose blend. */
export const HAND_OVER_S = 0.18;
/** Duration (s) of the opacity crossfade at contact and release. */
export const CROSSFADE_S = 0.08;

/** Held pill physical dimensions in world metres. */
export const PILL_WIDTH_M = 0.28;
export const PILL_HEIGHT_M = 0.11;

/** Pocket anchor offsets and angles in her facing-local frame, authored and checked with the clips. */
export const POCKET_X_SCALE = 0.45;
export const POCKET_Y_OFFSET_M = 0.062;
export const POCKET_Z_OFFSET_M = -0.038;
export const POCKET_TILT_RAD = -0.12;
export const POCKET_ROLL_RAD = 0.42;
