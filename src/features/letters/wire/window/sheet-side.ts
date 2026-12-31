/** Tracks the side her Letters window opens on, reading again when a move of her window arrives during a read. */

import { createLogger } from "../../../../logger";

const log = createLogger("sheet-side");

type SheetSide = "left" | "right";

export interface SheetSideDeps {
  /** Whether her window moves are watched at all. */
  enabled: boolean;
  /** The side the sheet would open on now. */
  read(): Promise<SheetSide>;
  /** Calls `cb` after each move of her window; resolves to the unlisten. */
  onMoved(cb: () => void): Promise<() => void>;
}

export function trackSheetSide(deps: SheetSideDeps): {
  get(): SheetSide;
  dispose(): void;
} {
  let side: SheetSide = "right";
  let reading = false;
  let again = false;
  let disposed = false;
  let offMove: (() => void) | undefined;

  async function refresh(): Promise<void> {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        try {
          const next = await deps.read();
          if (!disposed) side = next;
        } catch (error) {
          log.warn("letter_mark_side_failed", { error: String(error) });
        }
      } while (again && !disposed);
    } finally {
      reading = false;
    }
  }

  if (deps.enabled) {
    void refresh();
    void deps
      .onMoved(() => void refresh())
      .then((unlisten) => {
        if (disposed) {
          unlisten();
          return;
        }
        offMove = unlisten;
      })
      .catch((error) => log.warn("letter_mark_move_listen_failed", { error: String(error) }));
  }

  return {
    get: () => side,
    dispose() {
      if (disposed) return;
      disposed = true;
      offMove?.();
      offMove = undefined;
    },
  };
}
