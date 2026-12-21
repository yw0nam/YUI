/** Clip ids, dimensions, fade, and placement constants for the held Notepad. */

/** Registered clip id played while her right hand brings the Notepad in and both hands take it. */
export const NOTEPAD_RAISE_CLIP_ID = "note_raise";
/** Registered loop clip id played while she holds the Notepad at her chest. */
export const NOTEPAD_HOLD_CLIP_ID = "note_hold";
/** Registered clip id played while her left arm drops and her right hand takes the Notepad out. */
export const NOTEPAD_LOWER_CLIP_ID = "note_lower";
/** Registered clip ids that a caller must preload through preloadMotion before asking for the Notepad. */
export const NOTEPAD_CLIP_IDS = [
  NOTEPAD_RAISE_CLIP_ID,
  NOTEPAD_HOLD_CLIP_ID,
  NOTEPAD_LOWER_CLIP_ID,
] as const;

/** Notepad width in world metres: note_hold leaves about 0.27 m between her wrists, measured on AvatarSample_A, and the pad sits between her palms. */
export const NOTEPAD_WIDTH_M = 0.22;
/** Notepad height in world metres: taller than it is wide, like a small hand pad. */
export const NOTEPAD_HEIGHT_M = 0.28;

/** Duration (s) of the opacity fade in and out, matching --yui-dur-fast. */
export const NOTEPAD_FADE_S = 0.14;

/** Raises the pad from the wrists' midpoint so her hands sit at its lower third (height / 6 ≈ 0.047 m). */
export const NOTEPAD_Y_OFFSET_M = 0.047;
/** Keeps the sheet 2 cm in front of her hands; +Z points toward her front in her facing frame, the way the held pill's -Z pocket sits behind them. */
export const NOTEPAD_Z_OFFSET_M = 0.02;
