/** The launch bottom-edge entrance staging knobs. */
import { isObject } from "../shared";
import { num, positive, type SectionContext } from "./helpers";
import type { EntranceConfig } from "./types";

const workAreaFraction = (v: number): boolean => v > 0 && v <= 1;

// entrance — the staged launch entrance from the monitor's bottom edge.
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
    for (const field of ["wide_width_ratio", "wide_height_ratio"] as const) {
      entrance[field] = num(
        issues,
        rawEntrance,
        "entrance",
        field,
        workAreaFraction,
        "a finite number in (0, 1]",
      );
    }
    entrance.peek_zoom = num(
      issues,
      rawEntrance,
      "entrance",
      "peek_zoom",
      positive,
      "a finite number > 0",
    );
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
