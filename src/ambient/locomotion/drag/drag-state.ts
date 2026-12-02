/** drag-state — the user's drag of her window: grabbed until let go, unsettled until its drop comes to rest, and where it rested. */

import type { DropSettle } from "../../../dispatcher/sources/gesture/window-drop/window-drop-source";

export interface DragState {
  /** The drag starts (true) or the window is let go (false). */
  set(grabbed: boolean): void;
  /** True from the drag's start until the window is let go. */
  isGrabbed(): boolean;
  /** True from the drag's start until its drop comes to rest. */
  isUnsettled(): boolean;
  /** The drop came to rest. */
  settled(outcome: DropSettle): void;
  /** Calls `cb` with where each drop came to rest; returns its disposer. */
  onSettled(cb: (outcome: DropSettle) => void): () => void;
}

export function createDragState(): DragState {
  let grabbed = false;
  let unsettled = false;
  const listeners = new Set<(outcome: DropSettle) => void>();

  return {
    set(next) {
      grabbed = next;
      if (next) unsettled = true;
    },
    isGrabbed: () => grabbed,
    isUnsettled: () => unsettled,
    settled(outcome) {
      unsettled = false;
      for (const cb of [...listeners]) cb(outcome);
    },
    onSettled(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
