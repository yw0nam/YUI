/** The launch bottom-edge entrance staging knobs. */
import { isObject } from "../shared";
import { num, positive, type SectionContext } from "./helpers";
import type { EntranceConfig } from "./types";

// entrance — the staged launch entrance from the window's bottom edge.
export function validateEntrance(
  raw: Record<string, unknown>,
  ctx: SectionContext,
): Partial<EntranceConfig> {
  const { issues } = ctx;
  const entrance: Partial<EntranceConfig> = {};
  const rawEntrance = raw.entrance;
  if (!isObject(rawEntrance)) {
    issues.push(`entrance must be an object (got: ${JSON.stringify(rawEntrance)})`);
  } else {
    for (const field of ["wide_width_ratio", "wide_height_ratio", "peek_zoom"] as const) {
      entrance[field] = num(
        issues,
        rawEntrance,
        "entrance",
        field,
        positive,
        "a finite number > 0",
      );
    }
    entrance.clip_floor_y = num(
      issues,
      rawEntrance,
      "entrance",
      "clip_floor_y",
      () => true,
      "a finite number",
    );
  }
  return entrance;
}
