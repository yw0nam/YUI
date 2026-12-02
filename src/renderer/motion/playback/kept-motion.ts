/**
 * kept-motion — the one oneshot that keeps its last frame once it ends. Its clip stays clamped
 * (clampWhenFinished) and its hand-over to the next motion waits for release(); a newer motion
 * starting forgets it.
 */

interface KeptMotion {
  /** A motion starts; it is the kept one when `keep`. */
  start(id: string, keep: boolean): void;
  /** A motion's clip ended: true when it is the kept one, whose hand-over then waits for release(). */
  park(id: string, handOver: () => void): boolean;
  /** Runs a parked hand-over now, or lets the kept motion hand over when it ends. */
  release(): void;
}

export function createKeptMotion(): KeptMotion {
  let keptId: string | null = null;
  let parked: (() => void) | null = null;

  return {
    start(id, keep) {
      keptId = keep ? id : null;
      parked = null;
    },
    park(id, handOver) {
      if (id !== keptId) return false;
      parked = handOver;
      return true;
    },
    release() {
      const handOver = parked;
      keptId = null;
      parked = null;
      handOver?.();
    },
  };
}
