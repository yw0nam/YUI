/** Holds her speaking state through a pause between sentences. */

export interface SpeakingHold {
  set(speaking: boolean): void;
  speaking(): boolean;
  dispose(): void;
}

/** 72 % of the pauses between spoken sentences measured in six days of logs are 2 s or less. */
const SPEAKING_HOLD_MS = 2000;

export function createSpeakingHold(onChange: () => void): SpeakingHold {
  let speaking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = (): void => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };

  const set = (next: boolean): void => {
    clearTimer();
    if (next) {
      if (speaking) return;
      speaking = true;
      onChange();
      return;
    }
    if (!speaking) return;
    timer = setTimeout(() => {
      timer = undefined;
      speaking = false;
      onChange();
    }, SPEAKING_HOLD_MS);
  };

  return {
    set,
    speaking: () => speaking,
    dispose: clearTimer,
  };
}
