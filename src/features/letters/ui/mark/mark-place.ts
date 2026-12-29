/** Pure placement of the letter mark beside her hips in pet-window px. */

/** 106 px from her midline on the 423 px standing figure in mocks/character-window/letters.html. */
const OFFSET_FRAC = 0.25;

interface MarkPlaceInput {
  hips: { x: number; y: number };
  charHpx: number;
  side: "left" | "right";
}

/** Target centre for the letter mark at hip height beside her. */
export function markPlace(input: MarkPlaceInput): { x: number; y: number } {
  const dx = OFFSET_FRAC * input.charHpx;
  return {
    x: input.side === "left" ? input.hips.x - dx : input.hips.x + dx,
    y: input.hips.y,
  };
}
