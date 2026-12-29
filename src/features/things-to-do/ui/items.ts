/** Things to do list items and Focus length options. */

import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { FocusChoice } from "../../../settings/rest/rest-choices";
import type { IconName } from "../../../ui/glyph/icon/icon-art";

export type ThingsItem =
  | {
      id: "focus";
      glyph: IconName;
      titleKey: string;
      kind: "focus";
    }
  | {
      id: "briefing" | "meeting" | "own_time";
      glyph: IconName;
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
  {
    id: "own_time",
    glyph: "letter",
    titleKey: "things.own_time_title",
    subKey: "things.own_time_sub",
    kind: "request",
    requestKey: "things.own_time_request",
  },
];

export const FOCUS_LENGTHS: readonly { choice: FocusChoice; labelKey: string }[] = [
  { choice: "focus_25", labelKey: "character_menu.rest_focus_25" },
  { choice: "focus_50", labelKey: "character_menu.rest_focus_50" },
];

/** The state a banner names, or null where the connect button says enough. */
export function availabilityBannerKey(availability: ThingsAvailability): string | null {
  if (availability === "plain") return "things.state_plain";
  return null;
}

/** Whether a list row is unavailable, and the key of its tooltip: the reason, or what a request sets up. */
export function itemRowState(
  item: ThingsItem,
  availability: ThingsAvailability,
): { disabled: boolean; tipKey?: string } {
  if (item.kind === "request" && availability !== "agent") {
    return {
      disabled: true,
      tipKey: availability === "none" ? "things.need_none" : "things.need_plain",
    };
  }
  return { disabled: false, tipKey: item.kind === "request" ? item.subKey : undefined };
}
