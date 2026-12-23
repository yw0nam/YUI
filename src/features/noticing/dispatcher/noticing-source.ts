/** Whether noticing is active: enabled, not paused, and the chosen provider's key accepted. */

import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";

export function noticingActive(
  settings: Pick<NoticingSettings, "enabled" | "paused" | "provider" | "accepted">,
): boolean {
  return settings.enabled && !settings.paused && settings.accepted[settings.provider];
}
