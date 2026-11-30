/**
 * Chip column — keeps the column inside the window and clear of a shown Ask card or bubble: it moves up,
 * then folds rows into one "+N" button, the non-urgent rows first and the oldest urgent groups last. The
 * button shows the folded rows until Collapse, Escape, a press elsewhere or the window losing focus. The
 * rows are the column's `[data-chip-count]` elements, set by the chips; urgent groups carry
 * `data-chip-urgent` and signal rows `data-chip-age`.
 */

import { shiftOf } from "../chips/fit-sheet";
import { t } from "../i18n";

/** The room kept above the surface under the column, and under the window's top edge or the status pill. */
const CLEARANCE_PX = 8;

/** The class on a row the column hides for want of room. */
export const CAPPED = "is-capped";

export type RowKind = "urgent" | "signals" | "threads" | "delegation";

export interface ColumnRow {
  top: number;
  bottom: number;
  kind: RowKind;
  count: number;
  /** When the row's newest chip arrived, in ms; 0 for a row with none. */
  age: number;
  /** Whether the row holds an open list or details sheet, which keeps it from folding. */
  pinned: boolean;
}

export interface ColumnPlan {
  /** How far the column moves up, in px. */
  shift: number;
  /** The indexes of the rows that hide. */
  hide: number[];
  /** The summed count of the hidden rows, shown by the "+N" row; 0 shows none. */
  folded: number;
  /** Whether an urgent group is among the hidden rows. */
  urgentFolded: boolean;
}

/** The order rows fold in: the delegation chip first, the Threads chip last of the non-urgent rows. */
const FOLD_ORDER: RowKind[] = ["delegation", "signals", "threads", "urgent"];

/** How far a column at `top` whose last row ends at `bottom` moves up to end at `limit`, its top stopping at `edge`. */
const moveUp = (bottom: number, top: number, limit: number, edge: number): number =>
  Math.max(0, Math.min(bottom - limit, top - edge));

/** Plans the column against `limit`, the lowest its last row may end; all values share one coordinate space. */
export function planColumn({
  rows,
  top,
  limit,
  edge,
  gap,
  foldRowHeight,
}: {
  rows: ColumnRow[];
  /** The column's top at its own place. */
  top: number;
  limit: number;
  /** The highest the column's top may move to. */
  edge: number;
  gap: number;
  foldRowHeight: number;
}): ColumnPlan {
  const bottom = rows.at(-1)?.bottom ?? top;
  const shift = moveUp(bottom, top, limit, edge);
  if (bottom - shift <= limit) return { shift, hide: [], folded: 0, urgentFolded: false };

  const start = top - shift;
  const height = (row: ColumnRow): number => row.bottom - row.top + gap;
  // Every kept row adds its height and the gap after it; the fold row comes last.
  let used = rows.reduce((sum, row) => sum + height(row), 0);
  // Urgent groups fold oldest first; rows of one kind otherwise fold from the bottom up.
  const order = rows
    .map((_, index) => index)
    .filter((index) => !rows[index]!.pinned)
    .sort(
      (a, b) =>
        FOLD_ORDER.indexOf(rows[a]!.kind) - FOLD_ORDER.indexOf(rows[b]!.kind) ||
        rows[a]!.age - rows[b]!.age ||
        b - a,
    );
  const hide: number[] = [];
  for (const index of order) {
    hide.push(index);
    used -= height(rows[index]!);
    if (start + used + foldRowHeight <= limit) break;
  }
  hide.sort((a, b) => a - b);
  return {
    shift,
    hide,
    folded: hide.reduce((sum, index) => sum + rows[index]!.count, 0),
    urgentFolded: hide.some((index) => rows[index]!.kind === "urgent"),
  };
}

/** The used `top` of a positioned element, which its transform leaves out. */
const usedTop = (el: Element): number => Number.parseFloat(getComputedStyle(el).top);

/** `el`'s box in the viewport, less the vertical move of its own transform, such as an entrance. */
function settledBox(el: Element): { top: number; bottom: number } {
  const moved = shiftOf(getComputedStyle(el).transform);
  const { top, bottom } = el.getBoundingClientRect();
  return { top: top - moved, bottom: bottom - moved };
}

/** A row's kind, read from the chip that made it. */
function kindOf(row: HTMLElement): RowKind {
  if (row.hasAttribute("data-chip-urgent")) return "urgent";
  if (row.matches(".yui-deleg")) return "delegation";
  return row.matches(".yui-threadchip") ? "threads" : "signals";
}

/** What hangs below a row, which the open column's scroll would clip; one appearing folds the rows back. */
const HANGING = ".yui-sigdetails, .yui-deleg__list.is-open";

/** A row whose list or details sheet is open. */
const PINNED = ':has(.yui-deleg__list.is-open, .yui-sigchip__open[aria-expanded="true"])';

/** Keeps the chip column of the surfaces at `root` inside the window and clear of their Ask card and bubble; returns its dispose. */
export function attachChipColumn(
  root: HTMLElement,
  {
    statusPill,
    onWindowBlur,
  }: {
    /** The status pill, which the column stays 8px under while it shows. */
    statusPill: HTMLElement;
    /** Calls `onBlur` each time the window loses focus; resolves to the unlisten. */
    onWindowBlur: (onBlur: () => void) => Promise<() => void>;
  },
): () => void {
  const column = root.querySelector<HTMLElement>(".yui-chip-column")!;
  const bubble = root.querySelector<HTMLElement>(".yui-bubble")!;
  const askSlot = root.querySelector<HTMLElement>(".yui-ask-slot")!;
  const fold = document.createElement("button");
  fold.type = "button";
  fold.className = "yui-chip-column__fold";
  fold.hidden = true;
  const dot = document.createElement("span");
  dot.className = "yui-sigchip__dot";
  dot.setAttribute("aria-hidden", "true");
  const label = document.createTextNode("");
  fold.append(dot, label);
  column.append(fold);
  let frame = 0;
  let open = false;
  let hung = false;

  function obstacleTop(): number | null {
    const card = askSlot.querySelector<HTMLElement>(".yui-ask-card:not([hidden])");
    if (card) return settledBox(card).top - root.getBoundingClientRect().top;
    const shown =
      !bubble.hidden &&
      bubble.classList.contains("is-visible") &&
      getComputedStyle(bubble).visibility !== "hidden";
    return shown ? usedTop(bubble) : null;
  }

  function edgeTop(): number {
    const shown = !statusPill.hidden && statusPill.classList.contains("is-visible");
    const pillBottom = shown ? settledBox(statusPill).bottom - root.getBoundingClientRect().top : 0;
    return pillBottom + CLEARANCE_PX;
  }

  function apply(): void {
    frame = 0;
    const scrolled = column.scrollTop;
    for (const row of column.querySelectorAll(`.${CAPPED}`)) row.classList.remove(CAPPED);
    column.style.maxHeight = "";
    if (column.lastElementChild !== fold) column.append(fold);
    fold.hidden = false;
    const rows = [...column.querySelectorAll<HTMLElement>("[data-chip-count]")].filter(
      (row) => row.getBoundingClientRect().height > 0,
    );
    // Rows are read against the column's own box, which moves with them.
    const top = usedTop(column);
    const offset = top - column.getBoundingClientRect().top;
    const boxes = rows.map((row): ColumnRow => {
      const box = settledBox(row);
      return {
        top: box.top + offset,
        bottom: box.bottom + offset,
        kind: kindOf(row),
        count: Number(row.dataset.chipCount),
        age: Number(row.dataset.chipAge ?? 0),
        pinned: row.matches(PINNED),
      };
    });
    const gap = Number.parseFloat(getComputedStyle(column).rowGap) || 0;
    const foldRowHeight = fold.getBoundingClientRect().height;
    const edge = edgeTop();
    const windowLimit = window.innerHeight - root.getBoundingClientRect().top - CLEARANCE_PX;
    const obstacle = obstacleTop();
    const plan = planColumn({
      rows: boxes,
      top,
      limit: obstacle === null ? windowLimit : obstacle - CLEARANCE_PX,
      edge,
      gap,
      foldRowHeight,
    });
    const hanging = column.querySelector(HANGING) !== null;
    if (plan.folded === 0 || (hanging && !hung)) open = false;
    hung = hanging;
    let shift = plan.shift;
    if (open) {
      // Every row shows over the surface, the button last; the window's bottom bounds the column, which scrolls.
      const end = (boxes.at(-1)?.bottom ?? top) + gap + foldRowHeight;
      shift = moveUp(end, top, windowLimit, edge);
      if (end - shift > windowLimit) column.style.maxHeight = `${windowLimit - (top - shift)}px`;
    } else {
      for (const index of plan.hide) rows[index]!.classList.add(CAPPED);
    }
    fold.hidden = plan.folded === 0;
    const urgent = plan.urgentFolded && !open;
    fold.classList.toggle("yui-sigchip--urgent", urgent);
    dot.hidden = !urgent;
    label.data = open ? t("sigchip.collapse") : t("sigchip.more", { n: plan.folded });
    fold.setAttribute(
      "aria-label",
      open ? t("sigchip.collapse") : t("sigchip.more_aria", { n: plan.folded }),
    );
    fold.setAttribute("aria-expanded", String(open));
    column.style.transform = shift > 0 ? `translateY(${-shift}px)` : "";
    column.scrollTop = scrolled;
    // The changes this frame made are no news to it.
    mutations.takeRecords();
  }

  function schedule(): void {
    if (frame === 0) frame = requestAnimationFrame(apply);
  }

  function close(): void {
    if (!open) return;
    open = false;
    schedule();
  }

  fold.addEventListener("click", () => {
    open = !open;
    schedule();
  });
  function onKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || !open) return;
    close();
    if (column.contains(document.activeElement)) fold.focus({ preventScroll: true });
  }
  function onPointerDown(e: PointerEvent): void {
    if (!column.contains(e.target as Node)) close();
  }
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onPointerDown, true);
  const unlistenBlur = onWindowBlur(close).catch(() => () => {});

  const mutations = new MutationObserver(schedule);
  mutations.observe(column, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "class", "data-chip-count", "data-chip-urgent", "data-chip-age"],
  });
  const surfaceAttributes = ["hidden", "class", "style"];
  mutations.observe(bubble, { attributes: true, attributeFilter: surfaceAttributes });
  mutations.observe(askSlot, {
    subtree: true,
    attributes: true,
    attributeFilter: surfaceAttributes,
  });
  mutations.observe(statusPill, { attributes: true, attributeFilter: ["hidden", "class"] });
  const resizes = new ResizeObserver(schedule);
  for (const el of [root, column, bubble, statusPill, ...askSlot.children]) resizes.observe(el);
  schedule();

  return () => {
    open = false;
    cancelAnimationFrame(frame);
    mutations.disconnect();
    resizes.disconnect();
    document.removeEventListener("keydown", onKeydown);
    document.removeEventListener("pointerdown", onPointerDown, true);
    void unlistenBlur.then((unlisten) => unlisten());
    for (const row of column.querySelectorAll(`.${CAPPED}`)) row.classList.remove(CAPPED);
    fold.remove();
    column.style.transform = "";
    column.style.maxHeight = "";
  };
}
