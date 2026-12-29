/** The Character menu: two pill columns beside her in the Character menu window, their lists swapped in place. */

import "./character-menu.css";
import { createElement } from "react";
import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { ResistibleAction } from "../../../contract/types";
import type { MenuKind, MenuRows, MenuState } from "../../../io/bridge/settings-bridge";
import { createLogger } from "../../../logger";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import { isFocusChoice, type RestChoice } from "../../../settings/rest/rest-choices";
import { t } from "../../../ui/i18n";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { createMenuHold } from "./hold";
import {
  capped,
  type ListId,
  listItems,
  type MenuItem,
  moreRightItems,
  restSamples,
  topItems,
} from "./items";
import { isActivateKey, menuKey } from "./keys";
import type { MenuSizes, Side } from "./layout";
import { createMenuDraw, drawMenu, type MeasureBox, type MenuPlacement } from "./menu-draw";
import { MenuView } from "./menu-view";
import { createMenuMotion, LIVE } from "./motion";
import { createMenuRows } from "./rows";

type Done = void | Promise<void>;

export interface MenuActions {
  talk(open: boolean): Done;
  things(): Done;
  rest(choice: RestChoice | "end"): Done;
  stepAside(): Done;
  clickThrough(on: boolean): Done;
  listen(on: boolean): Done;
  settings(page?: "character" | "voice"): Done;
  body(id: string): Done;
  voice(id: string): Done;
  pace(pace: BasePace): Done;
  threads(tab: "threads" | "terminal"): Done;
  letters(): Done;
  unified(on: boolean): Done;
  reset(): Done;
  turnOff(): Done;
  quit(): Done;
  take(side: "left" | "right"): Done;
  putBack(): Done;
  hover(over: "slot" | "held" | null): Done;
  resisted?(action: ResistibleAction): Done;
  /** A pick in a menu of rows. */
  row?(id: string): Done;
}

/** The pills and what stands in their place, which take the pointer, but for a column or a menu leaving. */
export const MENU_PILLS =
  ".yui-cmenu:not([hidden]):not(.is-closing) .yui-cmenu__col:not(.is-leaving) :is(.yui-cmenu__pill, .yui-cmenu__plate-row)";

/** The transparent Quit? target over her scene while she holds the pill. */
export const MENU_HELD = ".yui-cmenu:not([hidden]):not(.is-closing) .yui-cmenu__held";

const log = createLogger("character-menu");

/** The lists that swap into the left column. */
const LISTS: readonly ListId[] = ["rest", "more", "body", "voice", "pace"];
/** Where Back, Escape and a pick lead from a list: More for the ones it opens, else the top level. */
const parentOf = (id: ListId): ListId | null => (id === "more" || id === "rest" ? null : "more");
/** The rows the keyboard moves between: a divider and a status row are passed by. */
const KEY_ROWS = `:scope > button, :scope > .yui-cmenu__confirm`;
/** A pick right after a resisted one waits out the 320 ms spring before it can run. */
const RESIST_GUARD_MS = 320;

type ColumnKey = Side | ListId | "more-right";

/** What each column holds with `list` open: More fills both, and its own lists keep its right column. */
const columnKeys = (list: ListId | null): Record<Side, ColumnKey> => ({
  right: list === null || list === "rest" ? "right" : "more-right",
  left: list ?? "left",
});

/** What a menu of rows leaves out of her Character menu's drawing. */
const BARE = {
  name: "",
  attitude: null,
  confirm: null,
  resistedPill: null,
  taken: false,
  held: null,
};

export function createCharacterMenu(deps: {
  mount: HTMLElement;
  /** Read on each open: whose menu it is. */
  kind(): MenuKind;
  name(): string;
  read(): MenuState | MenuRows;
  /** Places and shows the window for the measured columns and says where the menu draws. */
  place(sizes: MenuSizes): Promise<MenuPlacement>;
  /** Hides the window once the menu has left the screen. */
  restore(opts?: { refocus?: boolean }): Promise<void>;
  actions: MenuActions;
  onBlur(cb: () => void): () => void;
  now?: () => number;
  reducedMotion?: () => boolean;
}): {
  open(): Promise<void>;
  close(): Promise<void>;
  refresh(): void;
  dispose(): void;
  isOpen(): boolean;
} {
  const { mount, actions } = deps;
  const now = deps.now ?? Date.now;
  const reducedMotion = deps.reducedMotion ?? prefersReducedMotion;
  const store = createMenuDraw();
  const view = mountReactRoot(mount, createElement(MenuView, { store }), {
    name: "character-menu",
  });

  // "leaving": the exit toward her chest is running, and a reopen takes it back.
  let phase: "closed" | "opening" | "open" | "leaving" | "closing" = "closed";
  let pending: Promise<void> = Promise.resolve();
  let list: ListId | null = null;
  let confirm: string | null = null;
  let placement: MenuPlacement | null = null;
  /** The Body and Voice options shown, which stay as they were at open while the current one is among them. */
  let options: Pick<MenuState, "bodies" | "voices"> = { bodies: [], voices: [] };
  const resistedOnce = new Set<string>();
  const bypassConfirmOnce = new Set<string>();
  const resistGuardUntil = new Map<string, number>();
  let resistedPill: string | null = null;
  let statusAnnouncement = "";
  const motion = createMenuMotion(mount, store);
  const hold = createMenuHold({
    mount,
    store,
    name: deps.name,
    actions,
    focusRow,
    render,
    setConfirm: (id) => {
      confirm = id;
    },
    setAnnouncement: (text) => {
      statusAnnouncement = text;
    },
    showQuitList: () => {
      motion.stop();
      list = "more";
      confirm = null;
    },
  });

  const rows = createMenuRows({
    read: deps.read,
    render,
    focusId: (id) => focusId(id),
    run: (id, closes) => {
      if (closes) closeThen(() => actions.row?.(id));
      else actions.row?.(id);
    },
  });

  function columnItems(state: MenuState, now = Date.now()): Record<ColumnKey, MenuItem[]> {
    const kind = deps.kind();
    const listed = { ...state, ...options };
    const lists = Object.fromEntries(LISTS.map((id) => [id, listItems(id, listed, now)]));
    return {
      ...topItems(kind, state, now),
      "more-right": moreRightItems(kind, state),
      ...lists,
    } as Record<ColumnKey, MenuItem[]>;
  }

  /** Reads the state now, taking new options only for a current one the shown options miss. */
  function readState(): MenuState {
    const state = deps.read() as MenuState;
    const keep = <T extends { id: string }>(shown: readonly T[], all: readonly T[], id: string) =>
      shown.some((o) => o.id === id) ? shown : capped(all, id);
    options = {
      bodies: keep(options.bodies, state.bodies, state.body),
      voices: keep(options.voices, state.voices, state.voice),
    };
    return state;
  }

  /** The boxes' sizes, drawn hidden for one read. */
  function sizesOf(boxes: MeasureBox[]): DOMRect[] {
    store.set({ measuring: boxes });
    const rects = [...mount.querySelectorAll(":scope > .yui-cmenu__measure")].map((box) =>
      box.getBoundingClientRect(),
    );
    store.set({ measuring: [] });
    return rects;
  }

  function measureRows(menu: MenuRows): MenuSizes {
    const rects = sizesOf(rows.boxes(menu));
    const most = (side: "width" | "height") => Math.max(...rects.map((r) => r[side]));
    return { right: most("width"), left: 0, height: most("height") };
  }

  /** The columns' widths and the tallest one across `sets`, with every check shown and each danger pill as its confirm row. */
  function measure(sets: readonly Record<ColumnKey, MenuItem[]>[]): MenuSizes {
    const keys = Object.keys(sets[0]!) as ColumnKey[];
    const boxes = sets.flatMap((items, n) =>
      keys.map((key) => ({ id: `${n}:${key}`, key, items: items[key] })),
    );
    const drawn = sizesOf(boxes).map((rect, i) => ({ key: boxes[i]!.key, rect }));
    const most = (side: "width" | "height", of: readonly ColumnKey[]): number =>
      Math.max(...drawn.filter((d) => of.includes(d.key)).map((d) => d.rect[side]));
    return {
      right: most("width", ["right", "more-right"]),
      // The Body and Voice lists hold the user's own names, so they take the widest of every column.
      left: most("width", keys),
      height: most("height", keys),
    };
  }

  /** Her columns now and in every Rest state. */
  function measureColumns(): MenuSizes {
    const state = readState();
    const samples = restSamples();
    return measure([
      columnItems(state),
      ...samples.states.map((sample) =>
        columnItems({ ...state, things: "ready", focusBreak: undefined, ...sample }, samples.now),
      ),
    ]);
  }

  /** The columns as drawn, in keyboard order: the right one first, so Talk leads. */
  const columns = (): { side: Side; key: ColumnKey }[] => {
    const keys = columnKeys(list);
    return (["right", "left"] as const).map((side) => ({ side, key: keys[side] }));
  };

  /** Redraws the menu; a column leaving in a list swap stays until its exit ends. */
  function render(): void {
    if (!placement) return;
    const menu = rows.shown();
    if (menu) {
      const columns = rows.columns(menu);
      const statusAnnouncement = menu.announcement;
      store.set({ ...drawMenu({ ...BARE, placement, columns, statusAnnouncement }), plate: null });
      return;
    }
    const state = readState();
    const items = columnItems(state);
    store.set(
      drawMenu({
        name: deps.name(),
        attitude: state.attitude,
        placement,
        confirm,
        resistedPill,
        statusAnnouncement,
        taken: hold.isTaken(),
        held: hold.heldTarget(),
        columns: columns().map(({ side, key }) => ({
          side,
          key,
          list: LISTS.includes(key as ListId) ? (key as ListId) : undefined,
          items: items[key],
        })),
      }),
    );
  }

  /** The columns left to right, as the keyboard moves between them. */
  const columnsByX = (): HTMLElement[] =>
    [...mount.querySelectorAll<HTMLElement>(LIVE)].sort(
      (a, b) => Number.parseFloat(a.style.left) - Number.parseFloat(b.style.left),
    );

  function focusRow(row: Element | null | undefined): void {
    const target = row?.classList.contains("yui-cmenu__confirm")
      ? (row.querySelector('[data-act="cancel"]') ?? row.querySelector("button"))
      : row;
    (target as HTMLElement | null | undefined)?.focus({ preventScroll: true });
  }

  const rowOf = (id: string): Element | null => mount.querySelector(`${LIVE} [data-id="${id}"]`);
  const focusId = (id: string): void => focusRow(rowOf(id));
  const firstPill = (): Element | null => mount.querySelector(`${LIVE} > button`);
  /** Focuses a row; one that left with the state hands focus to End now, else Back, else the first pill. */
  const focusKept = (id: string): void =>
    focusRow(rowOf(id) ?? rowOf("rest:end") ?? rowOf("back") ?? firstPill());

  /** Swaps the columns that change with `next`; a mouse swap crossfades the old ones out and the new ones in. */
  function show(next: ListId | null, focus: string, animate: boolean, goingUp = false): void {
    const from = columnKeys(list);
    const to = columnKeys(next);
    const sides = (["right", "left"] as const).filter((side) => from[side] !== to[side]);
    motion.swap(sides, animate ? { back: goingUp } : null, () => {
      list = next;
      confirm = null;
      render();
    });
    focusKept(focus);
  }

  /** Goes up one level, focus on the pill that opened the list. */
  function back(animate: boolean): void {
    if (list) show(parentOf(list), list, animate, true);
  }

  /** Closes, then runs `after` once the window is hidden, or failed to hide. */
  function closeThen(after: () => void, opts?: { refocus?: boolean }): void {
    void close(opts).then(after);
  }

  /** The picks that close the menu, each run once the window is hidden. */
  const closing: Partial<Record<string, () => void>> = {
    things: () => actions.things(),
    settings: () => actions.settings(),
    "body-more": () => actions.settings("character"),
    "voice-more": () => actions.settings("voice"),
    threads: () => actions.threads("threads"),
    letters: () => actions.letters(),
    terminal: () => actions.threads("terminal"),
  };

  /** The label the item draws right now, for the resistance announcement. */
  const itemLabel = (id: string): string =>
    mount.querySelector(`${LIVE} [data-id="${id}"] .yui-cmenu__label`)?.textContent ?? id;

  function pick(id: string, animate: boolean, viaKeyboard: boolean): void {
    const menu = rows.shown();
    if (menu) {
      rows.pick(menu, id);
      return;
    }
    if (id === "quit") {
      hold.pickQuit(placement?.fold ?? "none");
      return;
    }
    const state = readState();
    const [chosen, value] = id.split(":") as [string, string | undefined];
    const resistible = (state.resistibleActions ?? []).includes(id as ResistibleAction);
    if (resistible && !resistedOnce.has(id) && !reducedMotion()) {
      resistedOnce.add(id);
      if (id === "reset" || id === "turn-off") bypassConfirmOnce.add(id);
      resistGuardUntil.set(id, now() + RESIST_GUARD_MS);
      resistedPill = viaKeyboard ? null : id;
      statusAnnouncement = viaKeyboard
        ? t("character_menu.resisted_status", { name: deps.name(), label: itemLabel(id) })
        : "";
      actions.resisted?.(id as ResistibleAction);
      render();
      if (viaKeyboard) focusId(id);
      return;
    }
    if (resistedOnce.has(id) && now() < (resistGuardUntil.get(id) ?? 0)) return;
    const direct = bypassConfirmOnce.has(id);
    resistedPill = null;
    statusAnnouncement = "";
    if (direct) {
      bypassConfirmOnce.delete(id);
      if (id === "reset") {
        confirm = null;
        actions.reset();
        render();
        focusId(id);
        return;
      }
      if (id === "turn-off") {
        closeThen(actions.turnOff);
        return;
      }
    }
    if (id === "step_aside") {
      closeThen(() => actions.stepAside(), { refocus: false });
      return;
    }
    if (id === "click_through") {
      actions.clickThrough(!state.clickThrough);
      void close();
      return;
    }
    const after = closing[id] ?? (id === "talk" && !state.talk ? () => actions.talk(true) : null);
    if (after) closeThen(after);
    else if (id === "back") back(animate);
    else if ((LISTS as readonly string[]).includes(id)) {
      const items = listItems(id as ListId, { ...state, ...options }).filter(
        (i) => i.role !== "divider" && i.role !== "status",
      );
      const current = items.find((i) => i.role === "choice" && i.on);
      show(id as ListId, (current ?? items[1] ?? items[0]!).id, animate);
    } else if (chosen === "rest" && isFocusChoice(value as RestChoice)) {
      closeThen(() => actions.rest(value as RestChoice));
    } else if (value !== undefined) {
      if (chosen === "body") actions.body(value);
      if (chosen === "voice") actions.voice(value);
      if (chosen === "pace") actions.pace(value as BasePace);
      if (chosen === "rest") actions.rest(value as RestChoice | "end");
      back(animate);
    } else {
      if (id === "talk") actions.talk(false);
      if (id === "listen" || id === "unified") actions[id](!state[id]);
      if (id === "reset" || id === "turn-off") confirm = id;
      render();
      focusId(id);
    }
  }

  function answer(sure: boolean): void {
    const menu = rows.shown();
    if (menu) {
      if (sure) rows.confirm(menu);
      else rows.back(menu);
      return;
    }
    const was = confirm;
    if (!was) return;
    confirm = null;
    if (sure && was === "turn-off") {
      closeThen(actions.turnOff);
      return;
    }
    if (sure && was === "quit") {
      closeThen(actions.quit);
      return;
    }
    if (sure) actions.reset();
    render();
    focusId(was);
  }

  function onClick(e: MouseEvent): void {
    if (phase !== "open") return;
    const held = (e.target as Element).closest<HTMLButtonElement>(".yui-cmenu__held");
    if (held?.dataset.act === "held") {
      if (hold.canConfirm()) closeThen(actions.quit);
      return;
    }
    const button = (e.target as Element).closest<HTMLButtonElement>(`${LIVE} button`);
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    // A step draws its buttons where the last one's stood, so a double-click's second click is dropped.
    if (e.detail > 1 && rows.shown()) return;
    if (button.dataset.act) {
      answer(button.dataset.act === "sure");
      return;
    }
    // Enter and Space click with no click count: a key acts without motion.
    if (button.dataset.id) pick(button.dataset.id, e.detail > 0, e.detail === 0);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (phase !== "open") return;
    // Holding Enter or Space must not repeat a pick past the resist guard.
    if (e.repeat && isActivateKey(e.key)) {
      e.preventDefault();
      return;
    }
    if (hold.handleKey(e)) return;
    const active = document.activeElement;
    const rowEl = active?.closest(".yui-cmenu__col > *") ?? null;
    const cols = columnsByX();
    const colEl = rowEl?.parentElement ?? null;
    const column = colEl ? cols.indexOf(colEl) : -1;
    // Away from the pills, only Esc reaches the menu.
    if (column < 0 && e.key !== "Escape") return;
    // A render error left no menu: Esc closes at once, dropping any confirm.
    if (!mount.querySelector(".yui-cmenu")) {
      e.preventDefault();
      confirm = null;
      void close();
      return;
    }
    const listCol = cols.findIndex((c) => c.dataset.list);
    const rowsOf = (col: Element | null | undefined): Element[] =>
      col ? [...col.querySelectorAll(KEY_ROWS)] : [];
    const move = menuKey(e.key, e.shiftKey, {
      rows: cols.map((c) => rowsOf(c).length),
      column,
      row: rowEl ? rowsOf(colEl).indexOf(rowEl) : -1,
      listColumn: listCol < 0 ? null : listCol,
      confirming: confirm !== null || rows.stepping(),
      inConfirm: rowEl?.classList.contains("yui-cmenu__confirm") ?? false,
    });
    if (!move) return;
    e.preventDefault();
    switch (move.kind) {
      case "focus":
        focusRow(rowsOf(cols[move.column])[move.row]);
        return;
      case "cancel": {
        const menu = rows.shown();
        if (menu && !move.to) {
          rows.back(menu);
          return;
        }
        const was = confirm!;
        confirm = null;
        rows.reset();
        render();
        if (!move.to) {
          focusId(was);
          return;
        }
        focusRow(rowsOf(columnsByX()[move.to.column])[move.to.row]);
        return;
      }
      case "swap":
        focusRow([...(rowEl?.querySelectorAll("button") ?? [])].find((b) => b !== active));
        return;
      case "tab": {
        const all = [...mount.querySelectorAll<HTMLElement>(`${LIVE} button`)];
        const at = all.indexOf(active as HTMLElement);
        all[(at + move.by + all.length) % all.length]?.focus({ preventScroll: true });
        return;
      }
      case "back":
        back(false);
        return;
      case "close":
        void close();
    }
  }

  const inMenu = (target: EventTarget | null): boolean =>
    // Read live: a render error leaves no menu, and every target is outside it.
    target instanceof Node && (mount.querySelector(".yui-cmenu")?.contains(target) ?? false);

  // A right-click closes through contextmenu instead, so the press that closes the menu never reopens it.
  function onPointerDown(e: PointerEvent): void {
    if (phase === "open" && e.button !== 2 && !inMenu(e.target)) leave();
  }

  function onContextMenu(e: MouseEvent): void {
    if (phase !== "open") return;
    e.preventDefault();
    if (inMenu(e.target)) return;
    e.stopPropagation();
    leave();
  }

  /** Hides the window; a failed hide still leaves the menu closed, and close() never rejects. */
  function settle(opts?: { refocus?: boolean }): Promise<void> {
    return deps
      .restore(opts)
      .catch((err) => log.warn("restore_failed", { error: String(err) }))
      .finally(() => {
        phase = "closed";
      });
  }

  /** The exit toward her chest that a click elsewhere or a blur starts; a reopen takes it back. */
  function leave(): void {
    if (phase === "opening") void close();
    if (phase !== "open") return;
    phase = "leaving";
    motion.leave(() => void close());
  }

  async function open(): Promise<void> {
    if (phase === "leaving") {
      motion.takeBack();
      phase = "open";
      if (!inMenu(document.activeElement)) focusRow(mount.querySelector(`${LIVE} > *`));
      return;
    }
    if (phase !== "closed") return;
    phase = "opening";
    list = null;
    confirm = null;
    resistedOnce.clear();
    bypassConfirmOnce.clear();
    resistGuardUntil.clear();
    hold.reset();
    resistedPill = null;
    statusAnnouncement = "";
    options = { bodies: [], voices: [] };
    rows.reset();
    const menu = rows.shown();
    const measured = menu ? measureRows(menu) : measureColumns();
    const opening = (async () => {
      let placed: MenuPlacement;
      try {
        placed = await deps.place(measured);
      } catch (err) {
        phase = "closed";
        throw err;
      }
      // Closed while the window was placed: hide it at once.
      if (phase !== "opening") {
        await settle();
        return;
      }
      placement = placed;
      phase = "open";
      const label = menu?.label ?? t("character_menu.label", { name: deps.name() });
      store.set({ hidden: false, label });
      render();
      motion.enter();
      focusRow(menu ? firstPill() : rowOf("talk"));
    })();
    // open() rejects when the menu cannot be placed; close() waiting on it never does.
    pending = opening.catch(() => {});
    await opening;
  }

  /** Closes at once, ending any exit still running, and hides the window. */
  async function close(opts?: { refocus?: boolean }): Promise<void> {
    if (phase === "opening") phase = "closing";
    if (phase !== "open" && phase !== "leaving") return pending;
    phase = "closing";
    hold.reset();
    motion.stop();
    store.set({ hidden: true, columns: [], plate: null });
    pending = settle(opts);
    return pending;
  }

  const onPointerEnter = (e: PointerEvent): void => {
    if (phase === "open") hold.handleHover(e, true);
  };
  const onPointerLeave = (e: PointerEvent): void => {
    if (phase === "open") hold.handleHover(e, false);
  };

  mount.addEventListener("click", onClick);
  mount.addEventListener("pointerenter", onPointerEnter, true);
  mount.addEventListener("pointerleave", onPointerLeave, true);
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  const offBlur = deps.onBlur(leave);

  return {
    open,
    close,
    isOpen: () => phase === "open",
    refresh() {
      if (phase !== "open") return;
      const focused = document.activeElement?.closest<HTMLElement>(`${LIVE} [data-id]`)?.dataset.id;
      if (!rows.shown() && hold.sync(readState().hold, focused)) return;
      render();
      if (!focused) return;
      if (document.activeElement?.closest<HTMLElement>(`${LIVE} [data-id]`)?.dataset.id === focused)
        return;
      focusKept(focused);
    },
    dispose() {
      void close();
      offBlur();
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("contextmenu", onContextMenu, true);
      mount.removeEventListener("pointerenter", onPointerEnter, true);
      mount.removeEventListener("pointerleave", onPointerLeave, true);
      mount.removeEventListener("click", onClick);
      view.unmount();
    },
  };
}
