/** Settings search over the mounted tab panels: matches show under their tab, non-matches hide, a fold with a match opens. */

import { isSettingsTab, type SettingsTab } from "../../../../settings/panels/settings-tabs";
import "./settings-search.css";

const ROWS = ".yui-row, .yui-stack, .yui-gain, .yui-sec__head, .yui-tabgroup__head, summary";
const ROW_ELEMENTS = ".yui-row, .yui-stack, .yui-gain";
const GROUPS = ".yui-tabgroup, .yui-sec, .yui-group, .yui-disclosure-row, details";
/** Rows that open their fields in place: found by name, they stay closed and keep every field. */
const FOLD_ROWS = ".yui-disclosure-row, .yui-caution-row";
const TEXTS =
  ".yui-row__label, .yui-input-row__label, .yui-gain__label, .yui-row__sub, .yui-gain__sub, .yui-sec__title, .yui-tabgroup__title, .yui-viewpoint-reset";

type MatchListener = (matched: boolean) => void;
/** React rows that render `.is-match` from state, so the search never writes their class. */
const matchListeners = new WeakMap<Element, MatchListener>();
/** The folds each panel root's last query opened, closed on the next one. */
const openedFolds = new WeakMap<HTMLElement, Set<HTMLDetailsElement>>();

/** Registers a React row to receive its match state instead of having `.is-match` written to it. */
export function registerSearchMatch(el: Element, onMatch: MatchListener): () => void {
  matchListeners.set(el, onMatch);
  return () => {
    if (matchListeners.get(el) === onMatch) matchListeners.delete(el);
  };
}

// Inside a panel: its own hidden state (another tab, or no match) does not hide its rows.
const shown = (el: Element, panel: Element): boolean => {
  const hidden = el.closest("[hidden]");
  return !hidden || hidden === panel;
};

function rowText(row: Element, panel: Element): string {
  if (row.matches("summary")) {
    const title = row.querySelector(".yui-fold__title") ?? row;
    return shown(title, panel) ? (title.textContent ?? "").toLocaleLowerCase() : "";
  }
  const note = row.matches(".yui-sec__head") ? row.nextElementSibling : null;
  const parts = [
    ...[...row.querySelectorAll(TEXTS)]
      .filter((el) => shown(el, panel))
      .map((el) => el.textContent),
    ...[...row.querySelectorAll(".yui-sec__head [role=switch]")].map((el) =>
      el.getAttribute("aria-label"),
    ),
    note?.matches(".yui-sec__note") && shown(note, panel) ? note.textContent : "",
  ];
  return parts.join(" ").toLocaleLowerCase();
}

function setRowMatch(row: Element, matched: boolean): void {
  const listener = matchListeners.get(row);
  if (listener) listener(matched);
  else row.classList.toggle("is-match", matched);
}

function clearPanel(panel: HTMLElement): void {
  for (const row of panel.querySelectorAll(".is-match")) setRowMatch(row, false);
  for (const el of panel.querySelectorAll("[data-search-hidden]")) {
    el.removeAttribute("data-search-hidden");
  }
}

function hide(el: Element): void {
  el.setAttribute("data-search-hidden", "");
}

/** Applies `query` to every mounted tab panel and returns the match count of each tab. */
export function applySettingsSearch(root: HTMLElement, query: string): Record<SettingsTab, number> {
  const counts: Record<SettingsTab, number> = {
    talk: 0,
    voice: 0,
    character: 0,
    movement: 0,
    connection: 0,
    general: 0,
  };
  const opened = openedFolds.get(root);
  const panels = [...root.querySelectorAll<HTMLElement>(".yui-tabpanel")]
    .map((panel) => {
      const tab = panel.id.replace(/^yui-panel-/, "");
      return isSettingsTab(tab) ? { tab, panel } : null;
    })
    .filter((entry): entry is { tab: SettingsTab; panel: HTMLElement } => entry !== null);

  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) {
    if (opened) {
      for (const fold of opened) if (!fold.contains(document.activeElement)) fold.open = false;
      opened.clear();
    }
    for (const { panel } of panels) clearPanel(panel);
    return counts;
  }

  const previousOpened = openedFolds.get(root);
  if (previousOpened) {
    for (const fold of previousOpened)
      if (!fold.contains(document.activeElement)) fold.open = false;
    previousOpened.clear();
  }
  const nextOpened = previousOpened ?? new Set<HTMLDetailsElement>();
  openedFolds.set(root, nextOpened);

  for (const { tab, panel } of panels) {
    clearPanel(panel);
    const matches = [...panel.querySelectorAll(ROWS)].filter((row) => {
      const text = rowText(row, panel);
      return text !== "" && terms.every((term) => text.includes(term));
    });
    const matched = new Set<Element>(matches);
    counts[tab] = matches.length;
    for (const row of matches) {
      setRowMatch(row, true);
      for (
        let fold = (row.matches("summary") ? row.closest(FOLD_ROWS)?.parentElement : row)?.closest(
          "details",
        );
        fold;
        fold = fold.parentElement?.closest("details") ?? null
      ) {
        if (fold.open) continue;
        fold.open = true;
        nextOpened.add(fold);
      }
    }
    // A row or a group found by its own name keeps everything it holds.
    const named = matches
      .map((row) =>
        row.matches("summary")
          ? row.closest(FOLD_ROWS)
          : row.matches(".yui-tabgroup__head")
            ? row.parentElement
            : null,
      )
      .filter((holder) => holder !== null);
    for (const row of panel.querySelectorAll(ROW_ELEMENTS)) {
      if (matched.has(row) || [...matched].some((m) => row.contains(m))) continue;
      if (named.some((holder) => holder.contains(row))) continue;
      hide(row);
    }
    for (const group of panel.querySelectorAll(GROUPS)) {
      if ([...matched].some((row) => group.contains(row))) continue;
      if (named.some((holder) => holder.contains(group))) continue;
      hide(group);
    }
  }
  return counts;
}
