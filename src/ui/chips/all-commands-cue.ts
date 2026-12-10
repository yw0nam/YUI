/** The Allow all commands status cue's state: turn-off guard, retry error notice and draw payload backed by StatusDisclosure. */

import { t } from "../i18n";
import type { StatusDisclosure } from "./status-disclosure";
import type { StatusLabelDraw } from "./status-label-view";
import type { TurnNotice } from "./turn-notice";

/** Session-wide yui_exec Allow all commands source passed into the status label. */
export interface AllCommandsCue {
  on(): boolean;
  subscribe(cb: () => void): () => void;
  turnOff(): Promise<void>;
}

export interface AllCommandsCueHandlers {
  onPointerEnter(): void;
  onPointerLeave(): void;
  onFocus(): void;
  onBlur(): void;
  onReveal(): void;
  onTurnOff(): void;
}

export interface AllCommandsCueState {
  /** Current on/off state of Allow all commands for this character. */
  on(): boolean;
  /** Wrapped failure notice while Allow all commands stays on after a failed Turn off; null otherwise. */
  errorNotice(): TurnNotice | null;
  /** Monotonic id of the current turn-off error arrival; null when no error holds. */
  errorId(): number | null;
  /** Clears the failure notice before a retry runs. */
  clearError(): void;
  /** Calls turnOff() once at a time and sets the failure notice on rejection. */
  turnOff(): void;
  /** Event handlers wired into StatusLabelView for the icon button and revealed detail. */
  handlers: AllCommandsCueHandlers;
  /** Draw payload for StatusLabelView; null when no source was given. */
  draw(compact: boolean): StatusLabelDraw["allCommands"];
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
    if (!active) {
      offErr = false;
      disclosure.prune(new Set());
    }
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

  const handlers: AllCommandsCueHandlers = {
    onPointerEnter(): void {
      if (disposed || !on()) return;
      disclosure.handlers.onPointerEnter("allCommands");
    },
    onPointerLeave(): void {
      if (disposed) return;
      disclosure.handlers.onPointerLeave("allCommands");
    },
    onFocus(): void {
      if (disposed || !on()) return;
      disclosure.handlers.onFocusIn("allCommands");
    },
    onBlur(): void {
      if (disposed) return;
      disclosure.handlers.onFocusOut("allCommands");
    },
    onReveal(): void {
      if (disposed || !on()) return;
      disclosure.handlers.onReveal("allCommands");
    },
    onTurnOff: turnOff,
  };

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
    handlers,
    draw(compact: boolean): StatusLabelDraw["allCommands"] {
      if (!source) return null;
      const active = on();
      if (compact) disclosure.prune(new Set());
      return {
        shown: active,
        compact,
        expanded: active && !compact && disclosure.expanded() === "allCommands",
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
