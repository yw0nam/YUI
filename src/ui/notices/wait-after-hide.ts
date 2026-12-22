/** Waits 1000 ms after a line leaves her speech bubble, then runs `ready` when the bubble is clear of other lines and `mayShow` holds. */

const WAIT_AFTER_HIDE_MS = 1000;

export interface HideWait {
  /** Records that the bubble holds a line this module said last; the next report clears it. */
  spoke(): void;
  /** Whether the bubble still holds a line this module said last. */
  ours(): boolean;
  /** Whether the next line may show now: nothing else on screen and `mayShow` holds. */
  canShow(): boolean;
  dispose(): void;
}

export function createWaitAfterHide(deps: {
  surfaces: {
    /** Calls back true when her own bubble shows something, false when it hides. */
    onShown(cb: (shown: boolean) => void): () => void;
    /** Whether her own bubble is on the screen now, also with a reply or the Backlog reopened, which onShown does not report. */
    isOnScreen(): boolean;
  };
  /** Conditions besides her bubble being clear. */
  mayShow(): boolean;
  /** Runs once the wait ends and `canShow()` holds. */
  ready(): void;
}): HideWait {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ours = false;
  let disposed = false;
  const canShow = (): boolean =>
    !disposed && (ours || !deps.surfaces.isOnScreen()) && deps.mayShow();

  const stopListening = deps.surfaces.onShown((shown) => {
    ours = false;
    // A hide with nothing on the bubble, as opening the unified window reports, starts no wait.
    if (!deps.surfaces.isOnScreen()) return;
    clearTimeout(timer);
    if (shown) return;
    timer = setTimeout(() => {
      if (canShow()) deps.ready();
    }, WAIT_AFTER_HIDE_MS);
  });

  return {
    spoke() {
      ours = true;
    },
    ours: () => ours,
    canShow,
    dispose() {
      stopListening();
      clearTimeout(timer);
      // Keeps a read or an answer still pending off the disposed bubble.
      disposed = true;
      ours = false;
    },
  };
}
