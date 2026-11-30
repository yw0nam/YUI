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
import type { DelegationChipSettingsStore } from "../../settings/panels/delegation-chip-settings";
import { subscribe as subscribeLocale, t } from "../i18n";
import { afterFadeOut } from "../notices/fade-out";
import { CROSS_SVG } from "../quick-controls/constants";
import { fitSheet } from "./fit-sheet";
import { holdToFold } from "./hold-to-fold";
import { type ChipGroup, groupChips } from "./signal-chips-groups";
import type { SignalChipItem, SignalChipsModel } from "./signal-chips-model";
import { renderSignalDetails } from "./signal-details";

export interface SignalChips {
  el: HTMLElement;
  dispose(): void;
}

interface Pill {
  el: HTMLElement;
  open: HTMLButtonElement;
  src: HTMLElement;
  text: HTMLElement;
  /** The grouped row's total, drawn in a narrow column; empty on any other pill. */
  count: HTMLElement;
  x: HTMLButtonElement;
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
  mount.appendChild(el);

  let visible = false;
  const open = new Set<string>();
  let order: string[] = [];
  let openId: string | null = null;
  let cancelHide: (() => void) | null = null;
  // One pill per event id: a render updates it in place, so focus and the urgent pulse survive.
  const pills = new Map<string, Pill>();
  const rows = new Map<string, Row>();
  let details: { el: HTMLElement; item: SignalChipItem } | null = null;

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
    more.className = "yui-sigchip__more";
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
      requestAnimationFrame(() => el.classList.add("is-visible"));
      return;
    }
    el.classList.remove("is-visible");
    cancelHide = afterFadeOut(el, () => {
      if (!visible) el.hidden = true;
    });
  }

  function createPill(eventId: string, key: string): Pill {
    const pill = document.createElement("div");
    pill.innerHTML = `
      <button type="button" class="yui-sigchip__open">
        <span class="yui-sigchip__dot" aria-hidden="true"></span>
        <b class="yui-sigchip__src"></b>
        <span class="yui-sigchip__text"></span>
        <span class="yui-sigchip__count" aria-hidden="true"></span>
      </button>
      <button type="button" class="yui-sigchip__x">${CROSS_SVG}</button>
    `;
    const made: Pill = {
      el: pill,
      open: pill.querySelector(".yui-sigchip__open")!,
      src: pill.querySelector(".yui-sigchip__src")!,
      text: pill.querySelector(".yui-sigchip__text")!,
      count: pill.querySelector(".yui-sigchip__count")!,
      x: pill.querySelector(".yui-sigchip__x")!,
      fold: holdToFold(pill, collapsed),
      key,
    };
    made.open.addEventListener("click", () => {
      const more = pill.querySelector<HTMLElement>(".yui-sigchip__more");
      // A narrow column hides "+N", so the grouped pill unfolds its group instead.
      if (more && undrawn(more)) return toggle(made.key);
      openId = openId === eventId ? null : eventId;
      render();
      if (openId !== null) focusIn(".yui-sigdetails__close");
    });
    made.x.addEventListener("click", () => model.dismiss(eventId));
    // Capture, so a swallowed click never reaches the buttons.
    pill.addEventListener(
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

  function updatePill(pill: Pill, item: SignalChipItem): void {
    const { source, label, event_type, event_id } = item.group.envelope;
    const text = label ?? event_type;
    pill.el.className = `yui-sigchip yui-sigchip--${item.delivery}`;
    pill.x.hidden = false;
    pill.count.textContent = "";
    pill.src.textContent = source;
    pill.text.textContent = text;
    pill.open.setAttribute("aria-expanded", String(openId === event_id));
    pill.open.setAttribute(
      "aria-label",
      t("sigchip.chip_aria", { delivery: t(`signals.delivery_${item.delivery}`), source, text }),
    );
    pill.x.setAttribute("aria-label", t("sigchip.dismiss"));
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
    if (id !== null) pills.get(id)?.open.focus({ preventScroll: true });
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

  function pillOf(item: SignalChipItem, key: string): Pill {
    const id = item.group.envelope.event_id;
    const pill = pills.get(id) ?? createPill(id, key);
    pills.set(id, pill);
    pill.key = key;
    updatePill(pill, item);
    return pill;
  }

  /** Draws one group and returns its row: a lone pill, the newest pill with "+N", or the unfolded list. */
  function renderRow(key: string, items: SignalChipItem[]): HTMLElement {
    const row = rows.get(key) ?? createRow(key);
    rows.set(key, row);
    const unfolded = open.has(key);
    const n = items.length - 1;
    row.more.textContent = unfolded ? t("sigchip.collapse") : t("sigchip.more", { n });
    row.more.setAttribute(
      "aria-label",
      unfolded ? t("sigchip.collapse") : t("sigchip.more_aria", { n }),
    );
    row.more.setAttribute("aria-expanded", String(unfolded));
    if (unfolded) {
      items.forEach((item, index) => {
        const pill = pillOf(item, key);
        markRow(pill.el, null);
        place(pill.el, index, row.list);
      });
      place(row.more, 1, row.box);
      markRow(row.box, items);
      return row.box;
    }
    row.box.remove();
    const head = pillOf(items[0]!, key);
    markRow(head.el, items);
    if (n === 0) {
      row.more.remove();
      return head.el;
    }
    // The name carries the "+N" a narrow column hides.
    head.open.setAttribute(
      "aria-label",
      `${head.open.getAttribute("aria-label")}. ${t("sigchip.more_aria", { n })}`,
    );
    head.x.hidden = true;
    head.count.textContent = String(items.length);
    if (row.more.parentNode !== head.el) head.el.append(row.more);
    return head.el;
  }

  function render(): void {
    const items = model.list();
    if (items.length === 0) {
      openId = null;
      open.clear();
      renderDetails(undefined, 0);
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
      openId !== null && !opened && details?.el.contains(document.activeElement)
        ? (groups.find((g) => g.items.some((i) => i.group.envelope.event_id === openId))?.key ??
          pills.get(openId)?.key ??
          null)
        : null;
    if (!opened) openId = null;
    for (const [id, pill] of pills) {
      if (shownIds.has(id)) continue;
      pill.fold.dispose();
      pill.el.remove();
      pills.delete(id);
    }
    for (const [key, row] of rows) {
      if (order.includes(key)) continue;
      row.box.remove();
      row.more.remove();
      rows.delete(key);
    }
    groups.forEach((g, index) => {
      place(renderRow(g.key, g.items), index);
    });

    renderDetails(opened && !collapsed.get().collapsed ? opened : undefined, groups.length);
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
        : pills.get(group.items[0]!.group.envelope.event_id)?.open;
    target?.focus({ preventScroll: true });
  }

  function refit(): void {
    if (details) fitSheet(details.el, mount);
  }

  // The sheet is rebuilt only when what it shows changed, so focus inside it survives.
  function renderDetails(item: SignalChipItem | undefined, shownCount: number): void {
    if (!item) {
      details?.el.remove();
      details = null;
      return;
    }
    const stale = details?.item.said !== item.said || details?.item.group !== item.group;
    if (!details || stale) {
      const hadFocus = details?.el.contains(document.activeElement) ?? false;
      details?.el.remove();
      const id = item.group.envelope.event_id;
      details = {
        el: renderSignalDetails(item, {
          onClose: closeDetails,
          onDismiss: () => model.dismiss(id),
        }),
        item,
      };
      if (hadFocus)
        details.el
          .querySelector<HTMLElement>(".yui-sigdetails__close")
          ?.focus({ preventScroll: true });
    }
    place(details.el, shownCount);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && openId !== null) closeDetails();
  }
  document.addEventListener("keydown", onKeydown);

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
      document.removeEventListener("keydown", onKeydown);
      resizes.disconnect();
      moves.disconnect();
      offModel();
      offCollapsed();
      offLocale();
      el.remove();
    },
  };
}
