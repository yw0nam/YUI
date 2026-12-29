/** Main-window question at a Focus's start: whether her voice goes off for that Focus; a bound window wires none. */

import type { UtteranceIdentity } from "../../../contract";
import type { Logger } from "../../../logger";
import type { RestSettingsStore } from "../../../settings/rest/rest-settings";
import { t } from "../../../ui/i18n";
import { type NoticeSurfaces, sayNotice } from "../../../ui/notices/say-notice";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import type { WindowActiveHours } from "../dispatcher/window-active-hours";
import { OFFER_MS } from "./offer-ms";

export function wireFocusVoiceQuestion(deps: {
  bound: boolean;
  surfaces: NoticeSurfaces & Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest">;
  restSettings: Pick<RestSettingsStore, "setVoiceOff">;
  voiceAvailable(): boolean;
  /** Whether no turn runs, no speech is owed and her bubble can take the question. */
  mayAsk(): boolean;
  /** Calls back when `mayAsk` may have turned true. */
  onMayAsk(cb: () => void): () => void;
  log: Pick<Logger, "info">;
}): () => void {
  if (deps.bound) return () => {};
  const { surfaces, activeHours } = deps;
  /** The running Focus, named by its start. */
  const focusNow = (): number | undefined => {
    const state = activeHours.rest();
    return state?.kind === "focus" ? state.startedAt : undefined;
  };
  // A Focus already running when the window opens is not asked about.
  let handled = focusNow();
  let shown: { focus: number; line: UtteranceIdentity } | null = null;

  const answer = (focus: number, voiceOff: boolean): void => {
    // A press that arrives after its Focus ended answers nothing.
    if (focusNow() !== focus) return;
    if (voiceOff) deps.restSettings.setVoiceOff(true);
    deps.log.info("focus_voice_answered", { voice_off: voiceOff });
    surfaces.hideSpeech();
  };

  const tryAsk = (): void => {
    const focus = focusNow();
    if (focus === undefined || focus === handled || !deps.mayAsk()) return;
    handled = focus;
    if (!deps.voiceAvailable()) return;
    const line = { turn_id: `focus-voice:${focus}`, event_name: "focus.voice_question" };
    shown = { focus, line };
    sayNotice(surfaces, t("focus.voice_question"), line);
    surfaces.showSpeechActions(
      [
        { label: t("focus.voice_off"), onClick: () => answer(focus, true) },
        { label: t("focus.voice_keep"), onClick: () => answer(focus, false) },
      ],
      { for: line, expiresMs: OFFER_MS },
    );
  };

  const offs = [
    activeHours.subscribeRest(() => {
      if (shown && shown.focus !== focusNow()) {
        surfaces.showSpeechActions([], { for: shown.line });
        shown = null;
      }
      tryAsk();
    }),
    deps.onMayAsk(tryAsk),
  ];
  return () => {
    for (const off of offs) off();
  };
}
