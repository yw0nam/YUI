/** kept-motion — the one oneshot that keeps its last frame until released; a return to baseline asked meanwhile waits for the release. */

interface KeptMotion {
  /** A motion starts; it is the kept one when `keep`. */
  start(id: string, keep: boolean): void;
  /** A motion's clip ended: true when it is the kept one, whose hand-over then waits for release(). */
  park(id: string, handOver: () => void): boolean;
  /** True while a motion is kept: the return to baseline asked now waits for release(). */
  deferReturn(): boolean;
  /** Ends the keep: returns to baseline when one was asked meanwhile, else runs a parked hand-over or lets the clip hand over when it ends. */
  release(returnToBaseline: () => void): void;
}

export function createKeptMotion(): KeptMotion {
  let keptId: string | null = null;
  let parked: (() => void) | null = null;
  let returnAsked = false;

  return {
    start(id, keep) {
      keptId = keep ? id : null;
      parked = null;
      returnAsked = false;
    },
    park(id, handOver) {
      if (id !== keptId) return false;
      parked = handOver;
      return true;
    },
    deferReturn() {
      if (keptId === null) return false;
      returnAsked = true;
      return true;
    },
    release(returnToBaseline) {
      const handOver = returnAsked ? returnToBaseline : parked;
      keptId = null;
      parked = null;
      returnAsked = false;
      handOver?.();
    },
  };
}
