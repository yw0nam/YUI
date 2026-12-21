/** Placement and fade constants for the Mouth tape on her face. */

/** Clears the lips without floating. */
export const TAPE_GAP_M = 0.004;
/** The X's ends reach just past the mouth corners. */
export const TAPE_WIDTH_RATIO = 1.2;
/** The narrowest measured mouth, 2.2 cm, still gets an X that reads at 1×. */
export const TAPE_MIN_M = 0.03;
/** Longest tape side in metres: measured widths 2.2 to 6.2 cm, bounded so a wide jaw morph does not reach the cheeks. */
export const TAPE_MAX_M = 0.055;
/** Longest tape side as a share of the width her eyes span: ten of eleven measured models sit at 0.25 to 0.38, so only a wide jaw morph on a narrow face is trimmed. */
export const TAPE_EYE_SPAN_RATIO = 0.38;
/** Fade duration in seconds, matching --yui-dur-fast. */
export const TAPE_FADE_S = 0.14;
