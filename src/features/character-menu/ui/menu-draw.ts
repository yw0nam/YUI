/** What the Character menu draws: one snapshot the facade and its motion set, rendered before `set` returns. */

import type { Attitude } from "../../../contract/types";
import { createDrawStore, type DrawStore } from "../../../ui/react-root/draw-store";
import type { ListId, MenuItem } from "./items";
import type { ColumnBoxes, Fold, Side } from "./layout";

export type MenuAttitude = Attitude | "none" | null;

/** Where a column stands right beside the name plate. */
export type PlateBeside = "none" | "both" | Side;

export interface HeldTarget {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlyingDraw {
  x: number;
  y: number;
  transform: string;
  opacity: 0 | 1;
}

export interface DrawColumn {
  /** Its name and what it shows: a list swap changes it, so the incoming column never takes the outgoing one's node. */
  key: string;
  /** Which column it is: the right one holds Talk to Settings, the left one Body to More. */
  side: Side;
  /** The side of her it stands on. */
  stands: Side;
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
  /** The item drawn with the one-shot resistance spring. */
  resistedPill: string | null;
  /** True while she holds Quit: Quit draws as the slot and every other pill dims inert. */
  taken: boolean;
  /** A column of rows, whose one width wraps their words. */
  rows?: boolean;
}

export interface MeasureBox {
  id: string;
  rows?: boolean;
  items: MenuItem[];
}

export interface MenuDraw {
  hidden: boolean;
  label?: string;
  /** The exit toward her chest is running. */
  leaving: boolean;
  /** The last crossfade went back to the top level. */
  back: boolean;
  plate: { name: string; attitude: MenuAttitude; beside: PlateBeside; top: number } | null;
  /** The live columns in keyboard order: the right one first. */
  columns: DrawColumn[];
  /** The column fading out of a list swap, as it was when it left. */
  outgoing: DrawColumn | null;
  /** The boxes an open measures its columns in. */
  measuring: MeasureBox[];
  resistedPill: string | null;
  statusAnnouncement: string;
  /** The transparent Quit? target placed over her scene while held. */
  held: HeldTarget | null;
  /** The label-only Quit pill flying between its slot and her hands. */
  flying: FlyingDraw | null;
}

/** Where the menu draws, in the mount's px. */
export interface MenuPlacement {
  fold: Fold;
  columns: ColumnBoxes;
  /** The columns' shared top. */
  top: number;
  /** The columns reach up beside the name plate. */
  crowded: boolean;
  /** Where the columns enter from and leave toward. */
  chest: { x: number; y: number };
  /** Her head's top: her name sits above it. */
  head: number;
}

/** What the menu shows now, as the facade holds it. */
export interface DrawInput {
  name: string;
  attitude: MenuAttitude;
  placement: MenuPlacement;
  confirm: string | null;
  resistedPill: string | null;
  statusAnnouncement: string;
  taken: boolean;
  held: HeldTarget | null;
  /** In keyboard order: each column's side, its column state's key, and its rows. */
  columns: Pick<DrawColumn, "side" | "key" | "list" | "items" | "rows">[];
}

/** The plate and the live columns for `input`, placed on the grid beside her. */
export function drawMenu(
  input: DrawInput,
): Pick<MenuDraw, "plate" | "columns" | "resistedPill" | "statusAnnouncement" | "held"> {
  const { fold, top, crowded, chest, head } = input.placement;
  const beside: PlateBeside = !crowded ? "none" : fold === "none" ? "both" : fold;
  return {
    plate: { name: input.name, attitude: input.attitude, beside, top: head },
    resistedPill: input.resistedPill,
    statusAnnouncement: input.statusAnnouncement,
    held: input.held,
    columns: input.columns.map(({ side, key, list, items, rows }) => {
      const { left, width } = input.placement.columns[side];
      return {
        key: `${side}:${key}`,
        side,
        stands: fold === "none" ? side : fold,
        list,
        left,
        top,
        width,
        origin: `${chest.x - left}px ${chest.y - top}px`,
        items,
        confirm: input.confirm,
        resistedPill: input.resistedPill,
        taken: input.taken,
        rows,
      };
    }),
  };
}

export type MenuDrawStore = DrawStore<MenuDraw>;

export function createMenuDraw(): MenuDrawStore {
  return createDrawStore<MenuDraw>({
    hidden: true,
    leaving: false,
    back: false,
    plate: null,
    columns: [],
    outgoing: null,
    measuring: [],
    resistedPill: null,
    statusAnnouncement: "",
    held: null,
    flying: null,
  });
}
