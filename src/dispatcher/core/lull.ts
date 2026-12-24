/**
 * lull — the one owner of what a lull is.
 *
 * A lull starts when the user has been idle 60 s while present, comes back after at least
 * 5 minutes without input, or a Focus ends. Activity or leaving ends it, and one idle stretch
 * starts only one lull. Pure logic with an injected clock; the app wires the OS ticks and Focus end.
 */

/** 60 s without input while the user is still present. */
const IDLE_LULL_MS = 60_000;
/** 5 minutes without input before a return starts a lull. */
const AWAY_LULL_MS = 5 * 60_000;
/** Clock and OS sampling slack below which an idle drop is no activity. */
const ACTIVITY_SLACK_MS = 1_000;

export interface Lull {
  /** Called once at the start of each lull. */
  subscribe(cb: () => void): () => void;
  /** Feed one OS idle tick; null carries no presence signal. */
  idleTick(idleMs: number | null): void;
  /** Feed a Focus end. */
  focusEnded(): void;
  /** Whether the user is still in the lull that last started. */
  isInLull(): boolean;
  dispose(): void;
}

export function createLull(deps: {
  /** Idle ms at or below which the user counts as present. */
  presentMaxIdleMs: () => number;
  now?: () => number;
}): Lull {
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  let lastTickAt: number | undefined;
  let lastIdleMs: number | undefined;
  let idleLulled = false;
  let inLull = false;

  function startLull(): void {
    inLull = true;
    for (const cb of [...listeners]) cb();
  }

  function endLull(): void {
    inLull = false;
  }

  function idleTick(idleMs: number | null): void {
    if (idleMs === null || !Number.isFinite(idleMs)) return;
    const t = now();
    const present = idleMs <= deps.presentMaxIdleMs();
    let activity = false;
    let withoutInput = 0;
    if (lastTickAt !== undefined && lastIdleMs !== undefined) {
      const expected = lastIdleMs + (t - lastTickAt);
      activity = idleMs + ACTIVITY_SLACK_MS < expected;
      withoutInput = expected - idleMs;
    }
    lastTickAt = t;
    lastIdleMs = idleMs;

    if (!present) {
      endLull();
      return;
    }

    if (activity) {
      idleLulled = false;
      if (withoutInput >= AWAY_LULL_MS) {
        idleLulled = true;
        startLull();
        return;
      }
      endLull();
    }

    if (idleMs >= IDLE_LULL_MS && !idleLulled) {
      idleLulled = true;
      startLull();
    }
  }

  return {
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    idleTick,
    focusEnded() {
      idleLulled = true;
      startLull();
    },
    isInLull: () => inLull,
    dispose() {
      listeners.clear();
      inLull = false;
    },
  };
}
