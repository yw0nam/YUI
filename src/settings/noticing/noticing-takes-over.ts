/** Whether noticing takes over: active, may ask, agent connected, and an enabled reason that does not rest today. */

import { type DecisionHealth, mayAsk } from "./decision-health-settings";
import { isNoticingActive, type NoticingSettings } from "./noticing-settings";
import type { SpeakingReason } from "./speaking-reasons-settings";

function localDay(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function noticingTakesOver(input: {
  settings: Pick<NoticingSettings, "enabled" | "paused" | "provider" | "accepted">;
  health: Readonly<DecisionHealth>;
  agentConnected: boolean;
  reasons: readonly SpeakingReason[];
  now: number;
}): boolean {
  if (!input.agentConnected) return false;
  if (!isNoticingActive(input.settings)) return false;
  if (!mayAsk(input.health, input.now)) return false;
  const today = localDay(input.now);
  return input.reasons.some(
    (row) => row.enabled && !(row.rest_until !== undefined && row.rest_until > today),
  );
}
