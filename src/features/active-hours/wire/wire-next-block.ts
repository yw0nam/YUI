/** Main only: offers another Focus, and a way to decline, under her question at a break's end. */

import type { UtteranceIdentity } from "../../../contract";
import type { Logger } from "../../../logger";
import type { RestSettingsStore } from "../../../settings/rest/rest-settings";
import type { DraftSurfaces } from "../../../ui/surfaces/surfaces";
import type { WindowActiveHours } from "../dispatcher/window-active-hours";

export function wireNextBlock(_deps: {
  voice: {
    onUtteranceStart(cb: () => void): () => void;
    onUtteranceEnd(
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ): () => void;
  };
  surfaces: Pick<DraftSurfaces, "showSpeechActions" | "hideSpeech" | "onShown" | "onLineChange">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest" | "subscribeBreakEnded">;
  restSettings: Pick<RestSettingsStore, "start">;
  /** Her chat shows on her own bubble, not in the message window or the unified window. */
  isChatOnBubble(): boolean;
  log: Pick<Logger, "info">;
}): () => void {
  return () => {};
}
