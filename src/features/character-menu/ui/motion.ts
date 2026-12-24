/** The Character menu's motion: the entrance from her chest, the exit toward it, and a list swap's crossfade. */

import { createExit } from "./exit";
import type { Side } from "./layout";
import type { MenuDrawStore } from "./menu-draw";

/** The columns the menu acts on: a column leaving in a list swap is out of reach. */
export const LIVE = ".yui-cmenu__col:not(.is-leaving)";

export function createMenuMotion(
  mount: HTMLElement,
  store: MenuDrawStore,
): {
  /** The drawn columns and her name enter from her chest. */
  enter(): void;
  /** Redraws a list swap on `sides`; with `crossfade` the old columns fade out inert as the new ones come in. */
  swap(sides: readonly Side[], crossfade: { back: boolean } | null, redraw: () => void): void;
  /** Sends the menu toward her chest, then calls `done`; `takeBack` stops it first. */
  leave(done: () => void): void;
  takeBack(): void;
  /** Ends every exit at once, for a menu that closes now. */
  stop(): void;
} {
  const menuExit = createExit();
  const swapExit = createExit();

  /** Starts `els` from `state` for one frame and lets them transition to how they are drawn. */
  function from(els: readonly Element[], state: string): void {
    for (const el of els) el.classList.add(state);
    void mount.offsetWidth;
    for (const el of els) el.classList.remove(state);
  }

  return {
    enter() {
      from([...mount.querySelectorAll(".yui-cmenu__col, .yui-cmenu__plate")], "is-out");
    },
    swap(sides, crossfade, redraw) {
      swapExit.cancel();
      const { columns } = store.get();
      const old = crossfade ? columns.filter((c) => sides.includes(c.side)) : [];
      store.set(
        crossfade
          ? {
              back: crossfade.back,
              outgoing: old,
              columns: columns.filter((c) => !old.includes(c)),
            }
          : { outgoing: old },
      );
      redraw();
      if (old.length === 0) return;
      const entering = sides.map((side) => `${LIVE}.yui-cmenu__col--${side}`).join();
      from([...mount.querySelectorAll(entering)], "is-entering");
      swapExit.run([...mount.querySelectorAll(".yui-cmenu__col.is-leaving")], () =>
        store.set({ outgoing: [] }),
      );
    },
    leave(done) {
      store.set({ leaving: true });
      menuExit.run([...mount.querySelectorAll(LIVE)], done);
    },
    takeBack() {
      menuExit.cancel();
      store.set({ leaving: false });
    },
    stop() {
      menuExit.cancel();
      swapExit.cancel();
      store.set({ leaving: false, back: false, outgoing: [] });
    },
  };
}
