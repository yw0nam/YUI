/** The Allow all commands status cue's state: turn-off guard, retry error notice and draw payload. */

import { t } from "../i18n";
import type { StatusLabelDraw } from "./status-label-view";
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
  /** Wrapped failure notice while Allow all commands stays on after a failed Turn off; null otherwise. */
  errorNotice(): TurnNotice | null;
  /** Clears the failure notice before a retry runs. */
  clearError(): void;
  /** Calls turnOff() once at a time and sets the failure notice on rejection. */
  turnOff(): void;
  /** Draw payload for StatusLabelView; null when no source was given. */
  draw(compact: boolean): StatusLabelDraw["allCommands"];
  dispose(): void;
}

export function createAllCommandsCue(
  source: AllCommandsCue | undefined,
  onChange: () => void,
): AllCommandsCueState {
  let offErr = false;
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
    if (offErr) {
      offErr = false;
      onChange();
    }
    void source
      .turnOff()
      .catch(() => {
        if (disposed) return;
        offErr = true;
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
    clearError,
    turnOff,
    draw(compact: boolean): StatusLabelDraw["allCommands"] {
      if (!source) return null;
      const active = on();
      return {
        shown: active,
        compact,
        label: t("status.allow_all_on"),
        offLabel: t("status.allow_all_off"),
        ariaLabel: t("status.allow_all_off_aria"),
        tabIndex: active ? 0 : -1,
      };
    },
    dispose(): void {
      disposed = true;
      unsubscribe();
    },
  };
}
