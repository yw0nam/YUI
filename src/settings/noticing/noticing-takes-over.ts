/** Whether noticing takes over: active, may ask, agent connected, and an enabled reason that does not rest today. */

import { localDay } from "../local-day";
import { type DecisionHealth, mayAsk } from "./decision-health-settings";
import { isNoticingActive, type NoticingSettings } from "./noticing-settings";
import type { SpeakingReason } from "./speaking-reasons-settings";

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
