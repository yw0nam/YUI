/**
 * Signal chips — one pill per signal group beside the avatar, above the delegation chip.
 *
 * Pure renderer — firing ≠ judgment: source, label, event type and items are drawn verbatim.
 * Urgent groups share one row per source, and batched ones one row after them: the newest one's pill,
 * whose "+N" unfolds the rest in place. A tap opens the group's details, the cross dismisses, and a held
 * press folds the chips with the delegation chip through the shared fold store. Each row root carries
 * `data-chip-count`, `data-chip-age` (its newest chip's received time) and, when urgent, `data-chip-urgent`.
 */

import "./signal-chips.css";
import { createElement } from "react";
import type { SignalGroup } from "../../../contract";
import type { DelegationChipSettingsStore } from "../../../settings/panels/delegation-chip-settings";
import { fitSheet } from "../../../ui/chips/fit-sheet";
import { holdToFold } from "../../../ui/chips/hold-to-fold";
import { afterFadeOut } from "../../../ui/fade-out/fade-out";
import { subscribe as subscribeLocale, t } from "../../../ui/i18n";
import { createDrawStore } from "../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { type ChipGroup, groupChips } from "./signal-chips-groups";
import type { SignalChipItem, SignalChipsModel } from "./signal-chips-model";
import {
  type MoreDraw,
  type PillDraw,
  type SignalChipsDraw,
  SignalChipsView,
} from "./signal-chips-view";

export interface SignalChips {
  el: HTMLElement;
  dispose(): void;
}

interface Pill {
  /** The pill's element: the view renders its buttons inside, and the facade places it. */
  host: HTMLElement;
  fold: ReturnType<typeof holdToFold>;
  /** The key of the group the pill is in. */
  key: string;
}

/** An unfolded group: its pills in a scroll box, then Collapse; folded, "+N" sits in the newest pill. */
interface Row {
  box: HTMLElement;
  list: HTMLElement;
  more: HTMLButtonElement;
}

/** What a render collects: the draw's lists, and each folded group's "+N" with the pill it joins. */
interface Drawn {
  pills: PillDraw[];
  mores: MoreDraw[];
  folded: [pill: HTMLElement, more: HTMLElement][];
}

/** Whether a stylesheet rule, such as the narrow column's, draws `el` not at all. */
const undrawn = (el: HTMLElement): boolean => getComputedStyle(el).display === "none";

export function createSignalChips({
  mount,
  model,
  collapsed,
}: {
  mount: HTMLElement;
  model: Pick<SignalChipsModel, "list" | "subscribe" | "dismiss">;
  collapsed: DelegationChipSettingsStore;
}): SignalChips {
  const el = document.createElement("div");
  el.className = "yui-sigchips";
  el.hidden = true;
  const draw = createDrawStore<SignalChipsDraw>({ pills: [], mores: [], details: null });
  const view = mountReactRoot(
    el,
    createElement(SignalChipsView, {
      store: draw,
      onOpen: openChip,
      onDismiss: (id) => model.dismiss(id),
      onCloseDetails: closeDetails,
    }),
    { name: "signal-chips" },
  );
  mount.appendChild(el);

  let visible = false;
  const open = new Set<string>();
  let order: string[] = [];
  let openId: string | null = null;
  let cancelHide: (() => void) | null = null;
  let showFrame: number | null = null;
  // One pill per event id: a render updates it in place, so focus and the urgent pulse survive.
  const pills = new Map<string, Pill>();
  const rows = new Map<string, Row>();
  // The group the sheet shows, and a key that changes with it so the sheet is rebuilt.
  let shown: SignalGroup | undefined;
  let sheetKey = 0;

  const sheet = (): HTMLElement | null => el.querySelector<HTMLElement>(".yui-sigdetails");
  const openerOf = (id: string): HTMLElement | null | undefined =>
    pills.get(id)?.host.querySelector<HTMLElement>(".yui-sigchip__open");

  function toggle(key: string): void {
    const unfolding = !open.has(key);
    if (unfolding) open.add(key);
    else open.delete(key);
    render();
    const row = rows.get(key);
    // Unfolding focuses the first revealed chip; folding keeps focus on "+N".
    if (unfolding) row?.list.children[1]?.querySelector<HTMLElement>(".yui-sigchip__open")?.focus();
    else row?.more.focus();
  }

  function createRow(key: string): Row {
    const box = document.createElement("div");
    box.className = "yui-sigchips__group";
    const list = document.createElement("div");
    list.className = "yui-sigchips__list";
    const more = document.createElement("button");
    more.type = "button";
    more.addEventListener("click", () => toggle(key));
    box.append(list);
    return { box, list, more };
  }

  function setVisible(next: boolean): void {
    if (visible === next) return;
    visible = next;
    cancelHide?.();
    if (next) {
      el.hidden = false;
      showFrame = requestAnimationFrame(() => {
        showFrame = null;
        el.classList.add("is-visible");
      });
      return;
    }
    if (showFrame !== null) {
      cancelAnimationFrame(showFrame);
      showFrame = null;
    }
    el.classList.remove("is-visible");
    cancelHide = afterFadeOut(el, () => {
      if (!visible) el.hidden = true;
    });
  }

  function createPill(key: string): Pill {
    const host = document.createElement("div");
    const made: Pill = { host, fold: holdToFold(host, collapsed), key };
    // Capture, so a swallowed click never reaches the buttons.
    host.addEventListener(
      "click",
      (e) => {
        if (made.fold.swallowClick()) {
          e.stopPropagation();
        } else if (collapsed.get().collapsed) {
          e.stopPropagation();
          collapsed.setCollapsed(false);
        }
      },
      true,
    );
    return made;
  }

  function openChip(id: string): void {
    const pill = pills.get(id)!;
    const more = pill.host.querySelector<HTMLElement>(".yui-sigchip__more");
    // A narrow column hides "+N", so the grouped pill unfolds its group instead.
    if (more && undrawn(more)) {
      toggle(pill.key);
      return;
    }
    openId = openId === id ? null : id;
    render();
    if (openId !== null) focusIn(".yui-sigdetails__close");
  }

  function focusIn(selector: string): void {
    el.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }

  /** Puts `node` at `index` among `parent`'s children, moving it only when it is elsewhere. */
  function place(node: HTMLElement, index: number, parent: HTMLElement = el): void {
    if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null);
  }

  function closeDetails(): void {
    const id = openId;
    openId = null;
    render();
    if (id !== null) openerOf(id)?.focus({ preventScroll: true });
  }

  /** Marks `row` as one of the column's rows, or, with no items, as a pill inside one. */
  function markRow(row: HTMLElement, items: SignalChipItem[] | null): void {
    const newest = items?.[0];
    row.toggleAttribute("data-chip-urgent", newest?.delivery === "urgent");
    if (!items || !newest) {
      delete row.dataset.chipCount;
      delete row.dataset.chipAge;
      return;
    }
    row.dataset.chipCount = String(items.length);
    row.dataset.chipAge = String(newest.received_at);
  }

  /** The item's pill, with the `more` chips folded behind its "+N", added to the draw. */
  function pillOf(item: SignalChipItem, key: string, more: number, drawn: PillDraw[]): Pill {
    const id = item.group.envelope.event_id;
    const pill = pills.get(id) ?? createPill(key);
    pills.set(id, pill);
    pill.key = key;
    pill.host.className = `yui-floating-chip yui-floating-chip--split yui-sigchip yui-sigchip--${item.delivery}`;
    drawn.push({ host: pill.host, item, expanded: openId === id, more });
    return pill;
  }

  /** Draws one group and returns its row: a lone pill, the newest pill with "+N", or the unfolded list. */
  function renderRow(key: string, items: SignalChipItem[], drawn: Drawn): HTMLElement {
    const row = rows.get(key) ?? createRow(key);
    rows.set(key, row);
    const unfolded = open.has(key);
    const n = items.length - 1;
    row.more.setAttribute(
      "aria-label",
      unfolded ? t("sigchip.collapse") : t("sigchip.more_aria", { n }),
    );
    row.more.setAttribute("aria-expanded", String(unfolded));
    row.more.className = unfolded ? "yui-floating-chip yui-sigchip__more" : "yui-sigchip__more";
    if (n > 0) drawn.mores.push({ key, host: row.more, n, unfolded });
    if (unfolded) {
      items.forEach((item, index) => {
        const pill = pillOf(item, key, 0, drawn.pills);
        markRow(pill.host, null);
        place(pill.host, index, row.list);
      });
      place(row.more, 1, row.box);
      markRow(row.box, items);
      return row.box;
    }
    row.box.remove();
    const head = pillOf(items[0]!, key, n, drawn.pills);
    markRow(head.host, items);
    if (n === 0) {
      row.more.remove();
      return head.host;
    }
    // "+N" joins the pill after its buttons render, so it follows them.
    drawn.folded.push([head.host, row.more]);
    return head.host;
  }

  function render(): void {
    const items = model.list();
    if (items.length === 0) {
      openId = null;
      open.clear();
      shown = undefined;
      draw.set({ details: null });
      setVisible(false);
      return;
    }
    const groups = groupChips(items, order);
    order = groups.map((g) => g.key);
    for (const g of groups) if (g.items.length < 2) open.delete(g.key);
    for (const key of open) if (!order.includes(key)) open.delete(key);
    const shownIds = new Set(
      groups
        .flatMap((g) => (open.has(g.key) ? g.items : g.items.slice(0, 1)))
        .map((i) => i.group.envelope.event_id),
    );
    const opened = items.find((i) => i.group.envelope.event_id === openId && shownIds.has(openId));
    // The sheet closes with its chip, and focus inside it goes to the chip's group.
    const refocus =
      openId !== null && !opened && sheet()?.contains(document.activeElement)
        ? (groups.find((g) => g.items.some((i) => i.group.envelope.event_id === openId))?.key ??
          pills.get(openId)?.key ??
          null)
        : null;
    if (!opened) openId = null;
    for (const [id, pill] of pills) {
      if (shownIds.has(id)) continue;
      pill.fold.dispose();
      pill.host.remove();
      pills.delete(id);
    }
    for (const [key, row] of rows) {
      if (order.includes(key)) continue;
      row.box.remove();
      row.more.remove();
      rows.delete(key);
    }
    const drawn: Drawn = { pills: [], mores: [], folded: [] };
    groups.forEach((g, index) => {
      place(renderRow(g.key, g.items, drawn), index);
    });

    const item = opened && !collapsed.get().collapsed ? opened : undefined;
    const rebuilt = item !== undefined && item.group !== shown;
    if (rebuilt) sheetKey++;
    const hadFocus = rebuilt && !!sheet()?.contains(document.activeElement);
    shown = item?.group;
    draw.set({
      pills: drawn.pills,
      mores: drawn.mores,
      details: item ? { item, key: sheetKey } : null,
    });
    for (const [host, more] of drawn.folded) if (more.parentNode !== host) host.append(more);
    if (hadFocus) focusIn(".yui-sigdetails__close");
    if (refocus !== null) focusGroup(refocus, groups);
    setVisible(true);
    refit();
  }

  /** Focuses what shows `key`'s group: its "+N" while it folds chips away, else its newest pill. */
  function focusGroup(key: string, groups: ChipGroup[]): void {
    const group = groups.find((g) => g.key === key);
    if (!group) {
      focusIn(".yui-sigchip__open");
      return;
    }
    const target =
      !open.has(key) && group.items.length > 1
        ? rows.get(key)?.more
        : openerOf(group.items[0]!.group.envelope.event_id);
    target?.focus({ preventScroll: true });
  }

  function refit(): void {
    const current = sheet();
    if (current) fitSheet(current, mount);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && openId !== null) closeDetails();
  }
  document.addEventListener("keydown", onKeydown);
  // Capture, since a disclosure's toggle does not bubble: the unfolded raw data grows the sheet.
  el.addEventListener("toggle", refit, true);

  // The column's height, its move, and the window size move the sheet's anchor.
  const resizes = new ResizeObserver(refit);
  resizes.observe(mount);
  resizes.observe(document.documentElement);
  const moves = new MutationObserver(refit);
  moves.observe(mount, { attributes: true, attributeFilter: ["style"] });

  function applyCollapsed(isFolded: boolean): void {
    el.classList.toggle("is-mini", isFolded);
    if (isFolded) openId = null;
    render();
  }

  const offModel = model.subscribe(render);
  const offCollapsed = collapsed.subscribe((s) => applyCollapsed(s.collapsed));
  const offLocale = subscribeLocale(render);
  applyCollapsed(collapsed.get().collapsed);

  return {
    el,
    dispose(): void {
      for (const pill of pills.values()) pill.fold.dispose();
      cancelHide?.();
      if (showFrame !== null) {
        cancelAnimationFrame(showFrame);
        showFrame = null;
      }
      document.removeEventListener("keydown", onKeydown);
      resizes.disconnect();
      moves.disconnect();
      offModel();
      offCollapsed();
      offLocale();
      view.unmount();
      el.remove();
    },
  };
}
