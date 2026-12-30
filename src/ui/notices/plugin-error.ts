/** A plugin failure's cause → its translated sentence, and whether Retry helps. */

import type { PluginErrorCode } from "../../io/mcp-host/mcp-host";
import { t } from "../i18n";

type Place = "settings" | "ask";

/** The i18n key of each cause's sentence; only a start timeout reads differently in Ask. */
const CAUSE_KEY: Record<PluginErrorCode, string | Record<Place, string>> = {
  network_error: "plugins.cause_network",
  incompatible_platform: "plugins.cause_platform",
  checksum_mismatch: "plugins.cause_checksum",
  start_timeout: {
    settings: "plugins.cause_timeout",
    ask: "plugin_request.cause_timeout",
  },
};

export function pluginErrorText(code: PluginErrorCode, place: Place): string {
  const key = CAUSE_KEY[code];
  return t(typeof key === "string" ? key : key[place]);
}

export function canRetry(code: PluginErrorCode | undefined): boolean {
  return code !== "incompatible_platform";
}
