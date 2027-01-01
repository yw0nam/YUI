/** One-at-a-time disclosure state for status-label icon segments: hover, focus, click, auto-fold and Escape. */

export type StatusSegmentKey =
  | "noticing"
  | "allCommands"
  | "screen"
  | "capture"
  | "voice"
  | "tool"
  | "voiceOff"
  | "rest"
  | "passthrough"
  | "failure"
  | "info";

export interface StatusDisclosureHandlers {
  onPointerEnter(key: StatusSegmentKey): void;
  onPointerLeave(key: StatusSegmentKey): void;
  onFocusIn(key: StatusSegmentKey): void;
  onFocusOut(key: StatusSegmentKey): void;
  onReveal(key: StatusSegmentKey): void;
}

export interface StatusDisclosure {
  /** Currently expanded segment key, or null while every segment rests as an icon. */
  expanded(): StatusSegmentKey | null;
  /** Opens a segment immediately and cancels pending timers. */
  reveal(key: StatusSegmentKey): void;
  /** Opens a segment on arrival (without firing onChange) and folds it after foldMs unless hovered or focused. */
  autoReveal(key: StatusSegmentKey, foldMs: number): void;
  /** Closes the named segment (or whichever is open) and cancels timers. */
  close(key?: StatusSegmentKey): void;
  /** Clears pending hide and auto-fold timers without changing the expanded state. */
  clearTimers(): void;
  /** Silently closes the expanded segment if it is no longer active. */
  prune(active: ReadonlySet<StatusSegmentKey>): void;
  /** True while the pointer or keyboard focus is inside the named segment. */
  isHeld(key: StatusSegmentKey): boolean;
  /** Event handlers wired into StatusLabelView for each segment. */
  handlers: StatusDisclosureHandlers;
  dispose(): void;
}

interface StatusDisclosureOptions {
  el: HTMLElement;
  onChange: () => void;
  readHideDelayMs: () => number;
  /** Keeps the named segment open across leave and window blur while its cue holds it. */
  keepOpen?: (key: StatusSegmentKey) => boolean;
  /** Called when both pointer and focus have left the named segment. */
  onHoldReleased?: (key: StatusSegmentKey) => void;
}

export function createStatusDisclosure({
  el,
  onChange,
  readHideDelayMs,
  keepOpen,
  onHoldReleased,
}: StatusDisclosureOptions): StatusDisclosure {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  let expandedKey: StatusSegmentKey | null = null;
  let hoveredKey: StatusSegmentKey | null = null;
  let focusedKey: StatusSegmentKey | null = null;
  let restoringFocus = false;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let foldTimer: ReturnType<typeof setTimeout> | null = null;
  let globalListening = false;
  let disposed = false;

  function clearHideTimer(): void {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function clearFoldTimer(): void {
    if (foldTimer !== null) {
      clearTimeout(foldTimer);
      foldTimer = null;
    }
  }

  function clearTimers(): void {
    clearHideTimer();
    clearFoldTimer();
  }

  function onDocKeyDown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey || expandedKey === null) return;
    const key = expandedKey;
    const seg = el.querySelector<HTMLElement>(`[data-status-seg="${key}"]`);
    const active = doc.activeElement;
    if (!seg || !(active instanceof Node) || !seg.contains(active)) return;
    e.preventDefault();
    hoveredKey = null;
    clearTimers();
    setExpanded(null);
    // Return focus to the icon button so unmounting an action button does not drop focus to document.body.
    const iconBtn = seg.querySelector<HTMLButtonElement>("[data-status-btn]");
    if (iconBtn && doc.activeElement !== iconBtn) {
      restoringFocus = true;
      try {
        iconBtn.focus();
      } finally {
        restoringFocus = false;
      }
    }
  }

  function hideImmediately(): void {
    const first = hoveredKey ?? focusedKey;
    const second = hoveredKey && focusedKey && hoveredKey !== focusedKey ? focusedKey : null;
    hoveredKey = null;
    focusedKey = null;
    clearTimers();
    setExpanded(null);
    if (first !== null) onHoldReleased?.(first);
    if (second !== null) onHoldReleased?.(second);
  }

  function hasFocus(key: StatusSegmentKey): boolean {
    if (focusedKey !== key) return false;
    const seg = el.querySelector<HTMLElement>(`[data-status-seg="${key}"]`);
    const active = doc.activeElement;
    // Unmounting an action button drops activeElement to body without firing focusout.
    if (!seg || !(active instanceof Node) || !seg.contains(active)) {
      focusedKey = null;
      return false;
    }
    return true;
  }

  function isHeld(key: StatusSegmentKey): boolean {
    return hoveredKey === key || hasFocus(key);
  }

  function releaseOutside(): void {
    if (expandedKey !== null && keepOpen?.(expandedKey)) {
      const key = expandedKey;
      const wasHeld = isHeld(key);
      hoveredKey = null;
      focusedKey = null;
      clearHideTimer();
      if (wasHeld) onHoldReleased?.(key);
      return;
    }
    hideImmediately();
  }

  function onWindowBlur(): void {
    releaseOutside();
  }

  function onVisibilityChange(): void {
    if (doc.visibilityState === "hidden") releaseOutside();
  }

  function syncGlobalListeners(): void {
    if (expandedKey !== null && !globalListening && !disposed) {
      doc.addEventListener("keydown", onDocKeyDown);
      doc.addEventListener("visibilitychange", onVisibilityChange);
      win?.addEventListener("blur", onWindowBlur);
      globalListening = true;
    } else if ((expandedKey === null || disposed) && globalListening) {
      doc.removeEventListener("keydown", onDocKeyDown);
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      win?.removeEventListener("blur", onWindowBlur);
      globalListening = false;
    }
  }

  function setExpanded(next: StatusSegmentKey | null): void {
    if (next === expandedKey) return;
    expandedKey = next;
    syncGlobalListeners();
    onChange();
  }

  function resetSilent(): void {
    clearTimers();
    hoveredKey = null;
    focusedKey = null;
    if (expandedKey !== null) {
      expandedKey = null;
      syncGlobalListeners();
    }
  }

  function scheduleHide(key: StatusSegmentKey): void {
    clearHideTimer();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (disposed || hoveredKey === key || focusedKey === key) return;
      if (expandedKey === key) setExpanded(null);
    }, readHideDelayMs());
  }

  function reveal(key: StatusSegmentKey): void {
    if (disposed) return;
    clearTimers();
    setExpanded(key);
  }

  function autoReveal(key: StatusSegmentKey, foldMs: number): void {
    if (disposed) return;
    // Never steal the open slot while the user is actively hovering or focusing another segment.
    if (
      (hoveredKey !== null && hoveredKey !== key) ||
      (focusedKey !== null && focusedKey !== key)
    ) {
      return;
    }
    clearTimers();
    expandedKey = key;
    syncGlobalListeners();
    foldTimer = setTimeout(() => {
      foldTimer = null;
      if (disposed || expandedKey !== key) return;
      if (hoveredKey !== null || focusedKey !== null) return;
      setExpanded(null);
    }, foldMs);
  }

  function close(key?: StatusSegmentKey): void {
    if (key === undefined || hoveredKey === key) hoveredKey = null;
    if (key === undefined || focusedKey === key) focusedKey = null;
    if (key !== undefined && expandedKey !== key) return;
    clearTimers();
    setExpanded(null);
  }

  function prune(active: ReadonlySet<StatusSegmentKey>): void {
    if (expandedKey !== null && !active.has(expandedKey)) resetSilent();
    if (hoveredKey !== null && !active.has(hoveredKey)) hoveredKey = null;
    if (focusedKey !== null && !active.has(focusedKey)) focusedKey = null;
  }

  const handlers: StatusDisclosureHandlers = {
    onPointerEnter(key): void {
      if (disposed) return;
      hoveredKey = key;
      clearHideTimer();
      if (expandedKey !== key) clearFoldTimer();
      setExpanded(key);
    },
    onPointerLeave(key): void {
      if (disposed) return;
      if (hoveredKey === key) hoveredKey = null;
      if (!hasFocus(key)) {
        onHoldReleased?.(key);
        if (expandedKey === key && foldTimer === null && !keepOpen?.(key)) scheduleHide(key);
      }
    },
    onFocusIn(key): void {
      if (disposed) return;
      focusedKey = key;
      if (restoringFocus) return;
      clearHideTimer();
      if (expandedKey !== key) clearFoldTimer();
      setExpanded(key);
    },
    onFocusOut(key): void {
      if (disposed) return;
      if (focusedKey === key) focusedKey = null;
      if (hoveredKey !== key) {
        onHoldReleased?.(key);
        if (expandedKey === key && foldTimer === null && !keepOpen?.(key)) scheduleHide(key);
      }
    },
    onReveal: reveal,
  };

  return {
    expanded: () => expandedKey,
    reveal,
    autoReveal,
    close,
    clearTimers,
    prune,
    isHeld,
    handlers,
    dispose(): void {
      disposed = true;
      resetSilent();
    },
  };
}
