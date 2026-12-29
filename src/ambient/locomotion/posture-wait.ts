/** Waiting for the renderer to let go of a held posture after a seat is released. */

import type { Renderer } from "../../renderer";

/** How long a released seat may take to let go of her posture before giving up (ms). */
export const POSTURE_WAIT_MS = 1000;

export interface PostureWait {
  /** Resolves true once no posture is held, false on the deadline or a cancel. */
  promise: Promise<boolean>;
  /** Settles on a cleared posture or the deadline at frame time `nowMs`. */
  step(nowMs: number): void;
  /** Settles false now. */
  cancel(): void;
}

export function createPostureWait(
  renderer: Pick<Renderer, "isPerched">,
  nowMs: number,
): PostureWait {
  const until = nowMs + POSTURE_WAIT_MS;
  let settle: (cleared: boolean) => void = () => {};
  let settled = false;
  const promise = new Promise<boolean>((resolve) => {
    settle = (cleared) => {
      if (settled) return;
      settled = true;
      resolve(cleared);
    };
  });
  return {
    promise,
    step(now) {
      if (settled) return;
      if (!renderer.isPerched()) settle(true);
      else if (now >= until) settle(false);
    },
    cancel: () => settle(false),
  };
}
