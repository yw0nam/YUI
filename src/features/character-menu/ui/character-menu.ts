/** The Character menu: two pill columns beside her in the Character menu window, their lists swapped in place. */

import "./character-menu.css";
import { createElement } from "react";
import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { ResistibleAction } from "../../../contract/types";
import type { MenuKind, MenuState } from "../../../io/bridge/settings-bridge";
import { createLogger } from "../../../logger";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import {
  type FocusChoice,
  isFocusChoice,
  type RestChoice,
} from "../../../settings/rest/rest-choices";
import { t } from "../../../ui/i18n";
import { isImeComposing } from "../../../ui/ime/is-ime-composing";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { createMenuHold } from "./hold";
import {
  capped,
  type GoalLine,
  type ListId,
  listItems,
  type MenuItem,
  restSamples,
  topItems,
} from "./items";
import { isActivateKey, menuKey } from "./keys";
import type { Fold, MenuWidths } from "./layout";
import { createMenuDraw, drawMenu } from "./menu-draw";
import { MenuView } from "./menu-view";
import { createMenuMotion, LIVE } from "./motion";

/** Where the menu draws, in the mount's px. */
export interface MenuPlacement {
  fold: Fold;
  /** The columns' shared top. */
  top: number;
  /** Where the columns enter from and leave toward. */
  chest: { x: number; y: number };
  /** Her head's top: her name sits above it. */
  head: number;
}

type Done = void | Promise<void>;

export interface MenuActions {
  talk(open: boolean): Done;
  rest(choice: RestChoice | "end"): Done;
  focus(start: { choice: FocusChoice; goal?: string }): Done;
  stepAside(): Done;
  clickThrough(on: boolean): Done;
  listen(on: boolean): Done;
  settings(page?: "body" | "voice"): Done;
  body(id: string): Done;
  voice(id: string): Done;
  pace(pace: BasePace): Done;
  threads(tab: "threads" | "terminal"): Done;
  unified(on: boolean): Done;
  reset(): Done;
  turnOff(): Done;
  quit(): Done;
  take(side: "left" | "right"): Done;
  putBack(): Done;
  hover(over: "slot" | "held" | null): Done;
  resisted?(action: ResistibleAction): Done;
}

/** The pills and the goal field, which take the pointer, but for a column or a menu leaving. */
export const MENU_PILLS =
  ".yui-cmenu:not([hidden]):not(.is-closing) .yui-cmenu__col:not(.is-leaving) :is(.yui-cmenu__pill, .yui-cmenu__field)";

/** The transparent Quit? target over her scene while she holds the pill. */
export const MENU_HELD = ".yui-cmenu:not([hidden]):not(.is-closing) .yui-cmenu__held";

const log = createLogger("character-menu");

/** The lists that swap into the left column, and Rest and its goal line, which swap into the right one. */
const LEFT_LISTS: readonly ListId[] = ["body", "voice", "pace", "more"];
const RIGHT_LISTS: readonly ListId[] = ["rest", "focus"];
const LISTS: readonly ListId[] = [...LEFT_LISTS, ...RIGHT_LISTS];
const onRight = (id: ListId | null): id is ListId => id !== null && RIGHT_LISTS.includes(id);
/** The goal field. */
const FIELD = ".yui-cmenu__field";
/** The rows the keyboard moves between: a divider and a status row are passed by. */
const KEY_ROWS = ":scope > button, :scope > .yui-cmenu__field, :scope > .yui-cmenu__confirm";
/** A pick right after a resisted one waits out the 320 ms spring before it can run. */
const RESIST_GUARD_MS = 320;

type ColumnKey = "right" | "left" | "all" | ListId;
type Side = "left" | "right";

export function createCharacterMenu(deps: {
  mount: HTMLElement;
  /** Read on each open: whose menu it is. */
  kind(): MenuKind;
  name(): string;
  read(): MenuState;
  /** Places and shows the window for the measured columns and says where the menu draws. */
  place(widths: MenuWidths): Promise<MenuPlacement>;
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
  /** The goal line as it opened: a break ending under it changes neither its Focus nor its text. */
  let goalLine: GoalLine | undefined;
  let confirm: string | null = null;
  let placement: MenuPlacement | null = null;
  let widths: Record<ColumnKey, number> | null = null;
  /** The state at open, cut to the Body and Voice options it shows, which stay until close. */
  let opened: MenuState | null = null;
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

  function columnItems(state: MenuState, now = Date.now()): Record<ColumnKey, MenuItem[]> {
    const kind = deps.kind();
    const top = topItems(kind, state, now);
    const lists = Object.fromEntries(
      LISTS.map((id) => [id, listItems(id, kind, state, now, goalLine)]),
    );
    return {
      right: top.right,
      left: top.left,
      all: [...top.right, ...top.left],
      ...lists,
    } as Record<ColumnKey, MenuItem[]>;
  }

  /** The state drawn now: the lists as they were at open, every other field as it is. */
  const drawn = (): MenuState => ({
    ...deps.read(),
    ...(opened && { bodies: opened.bodies, voices: opened.voices }),
  });

  /** The widest row of each column state across `sets`, with every check and On text shown, More with its confirm row. */
  function measure(sets: readonly Record<ColumnKey, MenuItem[]>[]): Record<ColumnKey, number> {
    const keys = Object.keys(sets[0]!) as ColumnKey[];
    store.set({
      measuring: sets.flatMap((items, n) =>
        keys.map((key) => ({
          id: `${n}:${key}`,
          items: items[key],
          confirm: items[key].find((i) => i.role === "danger") ?? null,
        })),
      ),
    });
    const boxes = [...mount.querySelectorAll(":scope > .yui-cmenu__measure")].map(
      (box) => box.getBoundingClientRect().width,
    );
    store.set({ measuring: [] });
    return Object.fromEntries(
      keys.map((key, k) => [key, Math.max(...sets.map((_, n) => boxes[n * keys.length + k] ?? 0))]),
    ) as Record<ColumnKey, number>;
  }

  /** The columns as drawn, in keyboard order: the right one first, so Talk leads. */
  function columns(): { side: Side; key: ColumnKey }[] {
    const fold = placement?.fold ?? "none";
    if (fold !== "none") return [{ side: fold, key: list ?? "all" }];
    return [
      { side: "right", key: onRight(list) ? list : "right" },
      { side: "left", key: list && !onRight(list) ? list : "left" },
    ];
  }

  /** Redraws the menu; a column leaving in a list swap stays until its exit ends. */
  function render(): void {
    if (!placement || !widths) return;
    const state = drawn();
    const items = columnItems(state);
    store.set(
      drawMenu({
        name: deps.name(),
        attitude: state.attitude,
        placement,
        centre: mount.clientWidth / 2,
        widths,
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
      ? row.querySelector(".yui-cmenu__cancel")
      : row;
    (target as HTMLElement | null | undefined)?.focus({ preventScroll: true });
  }

  const rowOf = (id: string): Element | null => mount.querySelector(`${LIVE} [data-id="${id}"]`);
  const focusId = (id: string): void => focusRow(rowOf(id));
  /** Focuses a list row; one that left with the state hands focus to End now, else Back. */
  const focusKept = (id: string): void => focusRow(rowOf(id) ?? rowOf("rest:end") ?? rowOf("back"));

  /** Swaps the list column; a mouse swap crossfades the old column out and the new one in. */
  function show(next: ListId | null, focus: string, animate: boolean): void {
    const fold = placement?.fold ?? "none";
    const side = fold !== "none" ? fold : onRight(next ?? list) ? "right" : "left";
    const back = next === null || list === "focus";
    motion.swap(side, animate ? { back } : null, () => {
      list = next;
      confirm = null;
      render();
    });
    focusId(focus);
  }

  function back(animate: boolean): void {
    const parent = list;
    if (parent === "focus" && goalLine) {
      show("rest", "back", animate);
      focusKept(`rest:${goalLine.choice}`);
    } else if (parent) show(null, parent, animate);
  }

  /** Closes, then runs `after` once the window is hidden, or failed to hide. */
  function closeThen(after: () => void, opts?: { refocus?: boolean }): void {
    void close(opts).then(after);
  }

  /** The picks that close the menu, each run once the window is hidden. */
  const closing: Partial<Record<string, () => void>> = {
    settings: () => actions.settings(),
    "body-more": () => actions.settings("body"),
    "voice-more": () => actions.settings("voice"),
    threads: () => actions.threads("threads"),
    terminal: () => actions.threads("terminal"),
  };

  /** The label the item draws right now, for the resistance announcement. */
  const itemLabel = (id: string): string =>
    mount.querySelector(`${LIVE} [data-id="${id}"] .yui-cmenu__label`)?.textContent ?? id;

  function pick(id: string, animate: boolean, viaKeyboard: boolean): void {
    if (id === "quit") {
      hold.pickQuit(placement?.fold ?? "none");
      return;
    }
    const state = drawn();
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
      const items = listItems(id as ListId, deps.kind(), state).filter(
        (i) => i.role !== "divider" && i.role !== "status",
      );
      show(id as ListId, (items.find((i) => i.on) ?? items[1] ?? items[0]!).id, animate);
    } else if (chosen === "rest" && isFocusChoice(value as RestChoice)) {
      goalLine = { choice: value as FocusChoice, goal: state.focusBreak?.goal };
      show("focus", "focus-goal", animate);
    } else if (value !== undefined) {
      if (chosen === "body") actions.body(value);
      if (chosen === "voice") actions.voice(value);
      if (chosen === "pace") actions.pace(value as BasePace);
      if (chosen === "rest") actions.rest(value as RestChoice | "end");
      if (chosen === "focus") {
        const goal = mount.querySelector<HTMLInputElement>(`${LIVE} ${FIELD}`)?.value;
        actions.focus({ choice: value as FocusChoice, goal });
      }
      show(null, chosen === "focus" ? "rest" : chosen, animate);
    } else {
      if (id === "talk") actions.talk(false);
      if (id === "listen" || id === "unified") actions[id](!state[id]);
      if (id === "reset" || id === "turn-off") confirm = id;
      render();
      focusId(id);
    }
  }

  function answer(sure: boolean): void {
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
    if (!button) return;
    if (button.dataset.act) {
      answer(button.dataset.act === "sure");
      return;
    }
    // Enter and Space click with no click count: a key acts without motion.
    if (button.dataset.id) pick(button.dataset.id, e.detail > 0, e.detail === 0);
  }

  function onKeydown(e: KeyboardEvent): void {
    // A key of a text composition belongs to the input method.
    if (phase !== "open" || isImeComposing(e)) return;
    const inField = document.activeElement?.matches(FIELD) ?? false;
    // Holding Enter or Space must not repeat a pick past the resist guard; the goal field types a held Space.
    if (e.repeat && isActivateKey(e.key) && !(inField && e.key !== "Enter")) {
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
      confirming: confirm !== null,
      inConfirm: rowEl?.classList.contains("yui-cmenu__confirm") ?? false,
      inField,
    });
    if (!move) return;
    e.preventDefault();
    switch (move.kind) {
      case "focus":
        focusRow(rowsOf(cols[move.column])[move.row]);
        return;
      case "cancel": {
        const was = confirm!;
        confirm = null;
        render();
        if (!move.to) {
          focusId(was);
          return;
        }
        focusRow(rowsOf(columnsByX()[move.to.column])[move.to.row]);
        return;
      }
      case "swap":
        focusRow(
          rowEl?.querySelector(
            active?.classList.contains("yui-cmenu__cancel")
              ? ".yui-cmenu__sure"
              : ".yui-cmenu__cancel",
          ),
        );
        return;
      case "tab": {
        const all = [...mount.querySelectorAll<HTMLElement>(`${LIVE} :is(button, ${FIELD})`)];
        const at = all.indexOf(active as HTMLElement);
        all[(at + move.by + all.length) % all.length]?.focus({ preventScroll: true });
        return;
      }
      case "start":
        if (goalLine) pick(`focus:${goalLine.choice}`, false, true);
        return;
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
    goalLine = undefined;
    confirm = null;
    resistedOnce.clear();
    bypassConfirmOnce.clear();
    resistGuardUntil.clear();
    hold.reset();
    resistedPill = null;
    statusAnnouncement = "";
    const state = deps.read();
    const atOpen: MenuState = {
      ...state,
      bodies: capped(state.bodies, state.body),
      voices: capped(state.voices, state.voice),
    };
    opened = atOpen;
    const samples = restSamples();
    const sets = [
      columnItems(atOpen),
      ...samples.states.map((sample) =>
        columnItems({ ...atOpen, focusBreak: undefined, ...sample }, samples.now),
      ),
    ];
    const measured = measure(sets);
    const most = (keys: readonly ColumnKey[]): number =>
      Math.max(...sets.flatMap((items) => keys.map((key) => items[key].length)));
    const opening = (async () => {
      let placed: MenuPlacement;
      try {
        placed = await deps.place({
          // Rest's list and its goal line swap into the right column, and into the one folded column.
          right: Math.max(measured.right, ...RIGHT_LISTS.map((key) => measured[key])),
          left: measured.left,
          all: Math.max(measured.all, ...RIGHT_LISTS.map((key) => measured[key])),
          lists: LEFT_LISTS.map((key) => measured[key]),
          rows: { none: most(["right", "left", ...LISTS]), folded: most(["all", ...LISTS]) },
        });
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
      widths = measured;
      phase = "open";
      store.set({ hidden: false, label: t("character_menu.label", { name: deps.name() }) });
      render();
      motion.enter();
      focusId("talk");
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
      if (hold.sync(drawn().hold, focused)) return;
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
