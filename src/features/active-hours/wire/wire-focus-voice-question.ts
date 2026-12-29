/** Main-window question at a Focus's start: whether her voice goes off for that Focus; a bound window wires none. */

import type { Logger } from "../../../logger";
import type { RestSettingsStore } from "../../../settings/rest/rest-settings";
import { t } from "../../../ui/i18n";
import { type NoticeSurfaces, sayNotice } from "../../../ui/notices/say-notice";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import type { WindowActiveHours } from "../dispatcher/window-active-hours";

export function wireFocusVoiceQuestion(deps: {
  bound: boolean;
  surfaces: NoticeSurfaces & Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest">;
  restSettings: Pick<RestSettingsStore, "setVoiceOff">;
  voiceAvailable(): boolean;
  mayAsk(): boolean;
  onMayAsk(cb: () => void): () => void;
  log: Pick<Logger, "info">;
}): () => void {
  if (deps.bound) return () => {};
  return deps.activeHours.subscribeRest(() => {
    sayNotice(deps.surfaces, t("focus.voice_question"));
    deps.surfaces.showSpeechActions([
      { label: t("focus.voice_off"), onClick: () => {} },
      { label: t("focus.voice_keep"), onClick: () => {} },
    ]);
  });
}
