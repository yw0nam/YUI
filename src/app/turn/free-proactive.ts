/** Detects active free-tier Gemini proactive/schedule state and turns both off when the user accepts the 429 action. */

import type { EndpointsConfig } from "../../contract";
import { GEMINI_PRESET } from "../../settings/backend/chat-provider-presets";
import type { createProactiveSettings } from "../../settings/cues/proactive-settings";
import type { createScheduleSettings } from "../../settings/cues/schedule-settings";

export function createFreeProactive(deps: {
  getEndpoints: () => EndpointsConfig;
  proactiveSettings: Pick<ReturnType<typeof createProactiveSettings>, "get" | "setEnabled">;
  scheduleSettings: Pick<ReturnType<typeof createScheduleSettings>, "get" | "setEnabled">;
}) {
  return {
    isActive(): boolean {
      return (
        deps.getEndpoints().chat_base_url.trim() === GEMINI_PRESET.url &&
        (deps.proactiveSettings.get().enabled || deps.scheduleSettings.get().enabled)
      );
    },
    stop(): void {
      deps.proactiveSettings.setEnabled(false);
      deps.scheduleSettings.setEnabled(false);
    },
  };
}

export type FreeProactive = ReturnType<typeof createFreeProactive>;
