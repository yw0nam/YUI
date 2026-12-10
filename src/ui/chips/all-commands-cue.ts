/** The Allow all commands status cue's state: icon-at-rest reveal, turn-off guard, retry error notice and draw payload. */

import { t } from "../i18n";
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
  el: HTMLElement,
  readHideDelayMs: () => number,
): AllCommandsCueState {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  let offErr = false;
  let turningOff = false;
  let expanded = false;
  let hovered = false;
  let focused = false;
  let restoringFocus = false;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let globalListening = false;
  let disposed = false;

  function clearHideTimer(): void {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function hideImmediately(): void {
    hovered = false;
    focused = false;
    clearHideTimer();
    setExpanded(false);
  }

  function onDocKeyDown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey || !expanded) return;
    const cue = el.querySelector<HTMLElement>(".yui-status__allow-all");
    const active = doc.activeElement;
    if (!cue || !(active instanceof Node) || !cue.contains(active)) return;
    e.preventDefault();
    hovered = false;
    clearHideTimer();
    setExpanded(false);
    // Return focus to the icon button so unmounting Turn off does not drop focus to document.body.
    const iconBtn = cue.querySelector<HTMLButtonElement>(".yui-status__allow-all-btn");
    if (iconBtn && doc.activeElement !== iconBtn) {
      restoringFocus = true;
      try {
        iconBtn.focus();
      } finally {
        restoringFocus = false;
      }
    }
  }

  function onWindowBlur(): void {
    hideImmediately();
  }

  function onVisibilityChange(): void {
    if (doc.visibilityState === "hidden") hideImmediately();
  }

  function syncGlobalListeners(): void {
    if (expanded && !globalListening && !disposed) {
      doc.addEventListener("keydown", onDocKeyDown);
      doc.addEventListener("visibilitychange", onVisibilityChange);
      win?.addEventListener("blur", onWindowBlur);
      globalListening = true;
    } else if ((!expanded || disposed) && globalListening) {
      doc.removeEventListener("keydown", onDocKeyDown);
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      win?.removeEventListener("blur", onWindowBlur);
      globalListening = false;
    }
  }

  function setExpanded(next: boolean): void {
    if (next === expanded) return;
    expanded = next;
    syncGlobalListeners();
    onChange();
  }

  function resetDisclosure(): void {
    clearHideTimer();
    hovered = false;
    focused = false;
    if (expanded) {
      expanded = false;
      syncGlobalListeners();
    }
  }

  function scheduleHide(): void {
    clearHideTimer();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (disposed || hovered || focused) return;
      setExpanded(false);
    }, readHideDelayMs());
  }

  function on(): boolean {
    const active = source?.on() ?? false;
    if (!active) {
      offErr = false;
      resetDisclosure();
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
    const wasExpanded = expanded;
    resetDisclosure();
    if (offErr || wasExpanded) {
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

  const handlers: AllCommandsCueHandlers = {
    onPointerEnter(): void {
      if (disposed || !on()) return;
      hovered = true;
      clearHideTimer();
      setExpanded(true);
    },
    onPointerLeave(): void {
      if (disposed) return;
      hovered = false;
      if (!focused) scheduleHide();
    },
    onFocus(): void {
      if (disposed || !on()) return;
      focused = true;
      if (restoringFocus) return;
      clearHideTimer();
      setExpanded(true);
    },
    onBlur(): void {
      if (disposed) return;
      focused = false;
      if (!hovered) scheduleHide();
    },
    onReveal(): void {
      if (disposed || !on()) return;
      clearHideTimer();
      setExpanded(true);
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
    clearError,
    turnOff,
    handlers,
    draw(compact: boolean): StatusLabelDraw["allCommands"] {
      if (!source) return null;
      const active = on();
      if (compact) resetDisclosure();
      return {
        shown: active,
        compact,
        expanded: active && !compact && expanded,
        label: t("status.allow_all_on"),
        offLabel: t("status.allow_all_off"),
        ariaLabel: t("status.allow_all_off_aria"),
        tabIndex: active ? 0 : -1,
      };
    },
    dispose(): void {
      disposed = true;
      resetDisclosure();
      unsubscribe();
    },
  };
}
