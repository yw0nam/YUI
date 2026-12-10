/** The Allow all commands status cue's state: turn-off guard and retry failure notice backed by StatusDisclosure. */

import { t } from "../i18n";
import type { StatusDisclosure } from "./status-disclosure";
import type { TurnNotice } from "./turn-notice";

/** Session-wide yui_exec Allow all commands source passed into the status label. */
export interface AllCommandsCue {
  on(): boolean;
  subscribe(cb: () => void): () => void;
  turnOff(): Promise<void>;
}

export interface AllCommandsCueState {
  /** Current on/off state of Allow all commands for this character. */
  on(): boolean;
  /** Failure notice while Allow all commands stays on after a failed Turn off; null otherwise. */
  errorNotice(): TurnNotice | null;
  /** Monotonic id of the current turn-off error arrival; null when no error holds. */
  errorId(): number | null;
  /** Clears the failure notice before a retry runs. */
  clearError(): void;
  /** Calls turnOff() once at a time and sets the failure notice on rejection. */
  turnOff(): void;
  dispose(): void;
}

export function createAllCommandsCue(
  source: AllCommandsCue | undefined,
  onChange: () => void,
  disclosure: StatusDisclosure,
): AllCommandsCueState {
  let offErr = false;
  let errSeq = 0;
  let turningOff = false;
  let disposed = false;

  function on(): boolean {
    const active = source?.on() ?? false;
    if (!active) offErr = false;
    return active;
  }

  function clearError(): void {
    if (!offErr) return;
    offErr = false;
    onChange();
  }

  function turnOff(): void {
    if (!source || turningOff || disposed) return;
    turningOff = true;
    const wasExpanded = disclosure.expanded() === "allCommands";
    const hadErr = offErr;
    offErr = false;
    disclosure.close("allCommands");
    if (hadErr && !wasExpanded) onChange();
    void source
      .turnOff()
      .catch(() => {
        if (disposed) return;
        offErr = true;
        errSeq += 1;
        onChange();
      })
      .finally(() => {
        turningOff = false;
      });
  }

  const unsubscribe = source?.subscribe(onChange) ?? ((): void => {});

  return {
    on,
    errorNotice(): TurnNotice | null {
      if (!on() || !offErr) return null;
      return {
        message: t("status.allow_all_off_err"),
        action: { label: t("status.allow_all_try_again"), onClick: turnOff },
        wrap: true,
      };
    },
    errorId: () => (on() && offErr ? errSeq : null),
    clearError,
    turnOff,
    dispose(): void {
      disposed = true;
      unsubscribe();
    },
  };
}
