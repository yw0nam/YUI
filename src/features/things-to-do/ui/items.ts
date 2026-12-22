/** Things to do list items and Focus length options. */

import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { FocusChoice } from "../../../settings/rest/rest-choices";
import { FOCUS_MIN } from "../../../settings/rest/rest-end";
import type { ThingsGlyph } from "./glyphs";

export type ThingsItem =
  | {
      id: "focus";
      glyph: ThingsGlyph;
      titleKey: string;
      subKey: string;
      kind: "focus";
    }
  | {
      id: "briefing" | "meeting";
      glyph: ThingsGlyph;
      titleKey: string;
      subKey: string;
      kind: "request";
      requestKey: string;
    };

export const THINGS_ITEMS: readonly ThingsItem[] = [
  {
    id: "focus",
    glyph: "focus",
    titleKey: "things.focus_title",
    subKey: "things.focus_sub",
    kind: "focus",
  },
  {
    id: "briefing",
    glyph: "sun",
    titleKey: "things.briefing_title",
    subKey: "things.briefing_sub",
    kind: "request",
    requestKey: "things.briefing_request",
  },
  {
    id: "meeting",
    glyph: "bell",
    titleKey: "things.meeting_title",
    subKey: "things.meeting_sub",
    kind: "request",
    requestKey: "things.meeting_request",
  },
];

export const FOCUS_LENGTHS: readonly { choice: FocusChoice; labelKey: string; minutes: number }[] =
  [
    { choice: "focus_25", labelKey: "character_menu.rest_focus_25", minutes: FOCUS_MIN.focus_25 },
    { choice: "focus_50", labelKey: "character_menu.rest_focus_50", minutes: FOCUS_MIN.focus_50 },
  ];

/** Banner state key for unavailable modes, or null when an agent is connected. */
export function availabilityBannerKey(availability: ThingsAvailability): string | null {
  if (availability === "none") return "things.state_none";
  if (availability === "plain") return "things.state_plain";
  return null;
}

/** Whether a list row is unavailable and which secondary line key it shows. */
export function itemRowState(
  item: ThingsItem,
  availability: ThingsAvailability,
): { disabled: boolean; subKey: string } {
  if (item.kind === "request" && availability !== "agent") {
    return {
      disabled: true,
      subKey: availability === "none" ? "things.need_none" : "things.need_plain",
    };
  }
  return { disabled: false, subKey: item.subKey };
}
