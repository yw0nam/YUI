/** What the Character menu draws: one snapshot the facade and its motion set, rendered before `set` returns. */

import type { Attitude } from "../../../contract/types";
import { createDrawStore, type DrawStore } from "../../../ui/react-root/draw-store";
import type { ListId, MenuItem } from "./items";
import { columnLeft, gridWidth } from "./layout";

export type MenuAttitude = Attitude | "none" | null;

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
  /** Its side and what it shows: a list swap changes it, so the incoming column never takes the outgoing one's node. */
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
  /** The item drawn with the one-shot resistance spring. */
  resistedPill: string | null;
  /** True while she holds Quit: Quit draws as the slot and every other pill dims inert. */
  taken: boolean;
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
  resistedPill: string | null;
  statusAnnouncement: string;
  /** The transparent Quit? target placed over her scene while held. */
  held: HeldTarget | null;
  /** The label-only Quit pill flying between its slot and her hands. */
  flying: FlyingDraw | null;
}

/** What the menu shows now, as the facade holds it. */
export interface DrawInput {
  name: string;
  attitude: MenuAttitude;
  /** The columns' shared top, her chest, and her head's top that the plate sits on. */
  placement: { top: number; chest: { x: number; y: number }; head: number };
  /** The mount's horizontal centre. */
  centre: number;
  /** The measured width of each column state, by its key. */
  widths: Readonly<Record<string, number>>;
  confirm: string | null;
  resistedPill: string | null;
  statusAnnouncement: string;
  taken: boolean;
  held: HeldTarget | null;
  /** In keyboard order: each column's side, its column state's key, and its rows. */
  columns: { side: "left" | "right"; key: string; list?: ListId; items: MenuItem[] }[];
}

/** The plate and the live columns for `input`, placed on the grid beside her. */
export function drawMenu(
  input: DrawInput,
): Pick<MenuDraw, "plate" | "columns" | "resistedPill" | "statusAnnouncement" | "held"> {
  const { top, chest, head } = input.placement;
  return {
    plate: { name: input.name, attitude: input.attitude, top: head },
    resistedPill: input.resistedPill,
    statusAnnouncement: input.statusAnnouncement,
    held: input.held,
    columns: input.columns.map(({ side, key, list, items }) => {
      const width = gridWidth(input.widths[key] ?? 0);
      const left = columnLeft(side, input.centre, width);
      return {
        key: `${side}:${key}`,
        side,
        list,
        left,
        top,
        width,
        origin: `${chest.x - left}px ${chest.y - top}px`,
        items,
        confirm: input.confirm,
        resistedPill: input.resistedPill,
        taken: input.taken,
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
