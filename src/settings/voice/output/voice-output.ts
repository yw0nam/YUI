/** Whether her voice is on, from the voice switch and a Focus that holds it off. */
import type { FlagSettingsStore } from "../../persisted-store";
import { isFocusChoice } from "../../rest/rest-choices";
import type { RestSettingsStore } from "../../rest/rest-settings";

export type VoiceOutput = {
  get(): { enabled: boolean };
  setEnabled(on: boolean): void;
  subscribe(cb: () => void): () => void;
  isHeldByFocus(): boolean;
};

export function createVoiceOutput({
  ttsSettings,
  restSettings,
}: {
  ttsSettings: Pick<FlagSettingsStore, "get" | "setEnabled" | "subscribe">;
  restSettings: Pick<RestSettingsStore, "get" | "setVoiceOff" | "subscribe">;
}): VoiceOutput {
  const listeners = new Set<() => void>();
  const unsubscribes: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hold = (): boolean => {
    const rest = restSettings.get();
    return rest !== null && isFocusChoice(rest.choice) && rest.voiceOff === true;
  };
  const isHeldByFocus = (): boolean => ttsSettings.get().enabled && hold();

  const notify = (): void => {
    for (const cb of [...listeners]) cb();
  };

  const clearTimer = (): void => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };

  const arm = (): void => {
    clearTimer();
    if (listeners.size === 0 || !isHeldByFocus()) return;
    const rest = restSettings.get();
    if (rest?.endsAt === undefined) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        if (isHeldByFocus()) {
          arm();
          return;
        }
        notify();
        arm();
      },
      Math.max(0, rest.endsAt - Date.now()),
    );
  };

  const followed = (): void => {
    arm();
    notify();
  };

  return {
    get: () => ({ enabled: ttsSettings.get().enabled && !hold() }),
    setEnabled(on: boolean): void {
      if (on) restSettings.setVoiceOff(false);
      ttsSettings.setEnabled(on);
    },
    subscribe(cb: () => void): () => void {
      listeners.add(cb);
      if (listeners.size === 1) {
        unsubscribes.push(ttsSettings.subscribe(followed), restSettings.subscribe(followed));
      }
      arm();
      return () => {
        if (!listeners.delete(cb)) return;
        if (listeners.size > 0) return;
        for (const off of unsubscribes.splice(0)) off();
        clearTimer();
      };
    },
    isHeldByFocus,
  };
}
