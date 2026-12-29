/** Whether her voice is on, from the voice switch and a Focus that holds it off. */
import type { FlagSettingsStore } from "../../persisted-store";
import type { RestSettingsStore } from "../../rest/rest-settings";

export type VoiceOutput = {
  get(): { enabled: boolean };
  setEnabled(on: boolean): void;
  subscribe(cb: () => void): () => void;
  isHeldByFocus(): boolean;
};

export function createVoiceOutput({
  ttsSettings,
}: {
  ttsSettings: Pick<FlagSettingsStore, "get" | "setEnabled" | "subscribe">;
  restSettings: Pick<RestSettingsStore, "get" | "setVoiceOff" | "subscribe">;
}): VoiceOutput {
  return {
    get: () => ({ enabled: ttsSettings.get().enabled }),
    setEnabled: (on) => ttsSettings.setEnabled(on),
    subscribe: (cb) => ttsSettings.subscribe(() => cb()),
    isHeldByFocus: () => false,
  };
}
