/** Content-free typing state for the composer: true while the user is typing, false after idle. */

/** Idle time after the last non-empty input before composing ends. */
export const COMPOSING_IDLE_MS = 3000;

export interface Composing {
  /** The field changed; non-empty text starts or extends a session. */
  input(value: string): void;
  /** Ends the session now, e.g. on blur, clear, submit or dismiss. */
  clear(): void;
  dispose(): void;
}

export function createComposing(onChange: (composing: boolean) => void): Composing {
  let composing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancelTimer(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  function set(next: boolean): void {
    if (next === composing) return;
    composing = next;
    onChange(next);
  }

  function restartTimer(): void {
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      set(false);
    }, COMPOSING_IDLE_MS);
  }

  return {
    input(value) {
      if (value.trim() === "") return;
      set(true);
      restartTimer();
    },
    clear() {
      cancelTimer();
      set(false);
    },
    dispose() {
      cancelTimer();
      set(false);
    },
  };
}
