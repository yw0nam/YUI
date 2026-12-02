/** What the Character menu draws: one snapshot the facade and its motion set, rendered before `set` returns. */

import { flushSync } from "react-dom";
import type { Attitude } from "../../contract/types";
import type { ListId, MenuItem } from "./items";

export type MenuAttitude = Attitude | "none" | null;

export interface DrawColumn {
  /** New for each column a list swap draws, so the incoming column never takes the outgoing one's node. */
  key: string;
  side: "left" | "right";
  list?: ListId;
  left: number;
  top: number;
  /** 0 leaves the width to the content. */
  width: number;
  /** The CSS transform-origin: her chest, from the column's corner. */
  origin: string;
  items: MenuItem[];
  /** The item drawn as its Sure?/Cancel row. */
  confirm: string | null;
}

export interface MeasureBox {
  id: string;
  items: MenuItem[];
  /** Drawn after the rows as its confirm row. */
  confirm: MenuItem | null;
}

export interface MenuDraw {
  hidden: boolean;
  label?: string;
  /** The exit toward her chest is running. */
  leaving: boolean;
  /** The last crossfade went back to the top level. */
  back: boolean;
  plate: { name: string; attitude: MenuAttitude; top: number } | null;
  /** The live columns in keyboard order: the right one first. */
  columns: DrawColumn[];
  /** The column fading out of a list swap, as it was when it left. */
  outgoing: DrawColumn | null;
  /** The boxes an open measures its column widths in. */
  measuring: MeasureBox[];
}

export interface MenuDrawStore {
  get(): MenuDraw;
  subscribe(cb: () => void): () => void;
  /** Merges `next` into the snapshot; the DOM shows it when this returns. */
  set(next: Partial<MenuDraw>): void;
}

export function createMenuDraw(): MenuDrawStore {
  let draw: MenuDraw = {
    hidden: true,
    leaving: false,
    back: false,
    plate: null,
    columns: [],
    outgoing: null,
    measuring: [],
  };
  const listeners = new Set<() => void>();
  return {
    get: () => draw,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next) {
      draw = { ...draw, ...next };
      flushSync(() => {
        for (const cb of listeners) cb();
      });
    },
  };
}
