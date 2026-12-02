/** drag-state — the user's drag of her window: grabbed until let go, unsettled until its drop comes to rest, and where it comes to rest. */

import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";

/** A 6 016 px fall (a 6K screen upright at 1x) under configs/avatar.json fall, 1 600 px/s² to 1 200 px/s, takes 5.39 s; the sit-down (sitter.ts:19) adds 0.5 s. */
const REST_DEADLINE_MS = 6000;

export interface DragState {
  /** The drag starts (true) or the window is let go (false). */
  set(grabbed: boolean): void;
  /** True from the drag's start until the window is let go. */
  isGrabbed(): boolean;
  /** True from the drag's start until its drop comes to rest. */
  isUnsettled(): boolean;
  /** The drop comes to rest; ignored while she is grabbed again. */
  settled(outcome: DropSettle): void;
  /** Calls `cb` with where each drop comes to rest; returns its disposer. */
  onSettled(cb: (outcome: DropSettle) => void): () => void;
}

export function createDragState(): DragState {
  let grabbed = false;
  let unsettled = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<(outcome: DropSettle) => void>();

  function settled(outcome: DropSettle): void {
    // A rest reported while she is grabbed again belongs to an earlier drop; the next one reports its own.
    if (grabbed) return;
    clearTimeout(deadline);
    deadline = undefined;
    unsettled = false;
    for (const cb of [...listeners]) cb(outcome);
  }

  return {
    set(next) {
      grabbed = next;
      clearTimeout(deadline);
      deadline = undefined;
      if (next) unsettled = true;
      // A drop that never reports its rest counts as on the floor once the longest one would have.
      else if (unsettled) deadline = setTimeout(() => settled("floor"), REST_DEADLINE_MS);
    },
    isGrabbed: () => grabbed,
    isUnsettled: () => unsettled,
    settled,
    onSettled(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
