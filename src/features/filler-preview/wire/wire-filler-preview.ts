/** Wires the settings bridge's Try and Stop to the preview slice, ending it when Settings closes or the pet window tears down. */

import type { SettingsBridge } from "../../../io/bridge/settings-bridge";
import { settingsWindowLabel } from "../../../io/window/openers/settings-window";
import { onSettingsStageEnded } from "../../../io/window/pet/window-dock";
import { createLogger } from "../../../logger";
import type { SettingsStores } from "../../../settings/settings-stores";
import { createVoiceOutput } from "../../../settings/voice/output/voice-output";
import { createFillerPreview, type FillerPreviewDeps } from "../ambient/filler-preview";

const log = createLogger("wire-filler-preview");

export function wireFillerPreview(deps: {
  boundId: string | null;
  bridge: Pick<
    SettingsBridge,
    | "onFillerPreview"
    | "onFillerPreviewStop"
    | "emitFillerPreviewEnded"
    | "emitFillerPreviewReceived"
  >;
  speech: FillerPreviewDeps["speech"];
  voice: FillerPreviewDeps["voice"];
  settings: Pick<SettingsStores, "ttsSettings" | "restSettings">;
  isAway: FillerPreviewDeps["isAway"];
  availability: FillerPreviewDeps["availability"];
  renderer: FillerPreviewDeps["renderer"];
  /** Test injection for the native settings close listener. */
  listenSettingsEnded?: typeof onSettingsStageEnded;
}): { dispose(): void } {
  const preview = createFillerPreview({
    speech: deps.speech,
    voice: deps.voice,
    voiceOutput: createVoiceOutput(deps.settings),
    isAway: deps.isAway,
    availability: deps.availability,
    renderer: deps.renderer,
    onReceived: (id) => deps.bridge.emitFillerPreviewReceived({ id }),
    onEnded: (ended) => deps.bridge.emitFillerPreviewEnded(ended),
  });
  const offRequest = deps.bridge.onFillerPreview((request) => preview.request(request));
  const offStop = deps.bridge.onFillerPreviewStop(({ id }) => preview.stop(id));
  let disposed = false;
  let offEnded: (() => void) | undefined;
  void (async () => {
    const listen = deps.listenSettingsEnded ?? onSettingsStageEnded;
    const off = await listen(settingsWindowLabel(deps.boundId), () => preview.stop());
    if (disposed) off();
    else offEnded = off;
  })().catch((error: unknown) => {
    log.warn("settings_end_watch_failed", { error: String(error) });
  });
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      offRequest();
      offStop();
      offEnded?.();
      offEnded = undefined;
      preview.dispose();
    },
  };
}
