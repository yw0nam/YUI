/** The size check a turn carrying a Skill command passes before it is sent. */
import type { Logger } from "../../logger";
import type { TurnErrorDetail } from "./turn-outcome";

/** The request transports' cap on a skill turn's items, the WebSocket frame's default. */
export const REQUEST_TURN_MAX_BYTES = 256 * 1024;

/** "skill_too_large", with the size reported, when the turn passes its cap; undefined when it fits. */
export function refuseOversizedSkill(
  size: { bytes: number; cap: number },
  log: Logger,
  onErrorDetail?: (detail: TurnErrorDetail) => void,
): "skill_too_large" | undefined {
  if (size.bytes <= size.cap) return undefined;
  log.warn("skill_too_large", size);
  onErrorDetail?.({ message: "", bytes: size.bytes });
  return "skill_too_large";
}

/** The UTF-8 size of a request transport's turn items. */
export function requestTurnSize(items: unknown): { bytes: number; cap: number } {
  return {
    bytes: new TextEncoder().encode(JSON.stringify(items)).length,
    cap: REQUEST_TURN_MAX_BYTES,
  };
}
