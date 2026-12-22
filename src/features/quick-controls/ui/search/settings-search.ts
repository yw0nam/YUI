/**
 * Settings search: the field over the rail. A row matches when every whitespace-separated term of
 * the query, case-folded, is in its shown label and sub-line; a section head is a row of its title,
 * its switch, its button and the note under it. While a query is set each rail
 * item shows its page's match count, a page with none dims, and matching rows carry `.is-match`.
 * A disclosure's summary is a row of its title. Rows inside a folded `<details>` count; the query
 * opens each fold that holds a match, and the next query or clearing it folds again what it opened,
 * except a fold that holds focus.
 * Escape on a set query or an empty field restores everything.
 */

import { flushSync } from "react-dom";
import "./settings-search.css";

const ROWS = ".yui-row, .yui-stack, .yui-gain, .yui-sec__head, summary";
const TEXTS =
  ".yui-row__label, .yui-input-row__label, .yui-gain__label, .yui-row__sub, .yui-gain__sub, .yui-sec__title, .yui-sec__head .yui-link-btn";

type MatchListener = (matched: boolean) => void;
/** React rows that render `.is-match` from state, so the search never writes their class. */
const matchListeners = new WeakMap<Element, MatchListener>();

/** Registers a React row to receive its match state instead of having `.is-match` written to it. */
export function registerSearchMatch(el: Element, onMatch: MatchListener): () => void {
  matchListeners.set(el, onMatch);
  return () => {
    if (matchListeners.get(el) === onMatch) matchListeners.delete(el);
  };
}

/** Binds the field rendered under `root` to the rail's tabs and their panels. */
export function bindSettingsSearch(root: HTMLElement): () => void {
  const found = root.querySelector<HTMLInputElement>(".yui-search__input");
  if (!found) return () => {};
  const input = found;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>(".yui-tab")];
  for (const tab of tabs) {
    tab.insertAdjacentHTML("beforeend", `<span class="yui-tab__count" hidden></span>`);
  }

  // Inside the page: its own panel is hidden while another page shows, so that does not count.
  const shown = (el: Element, panel: Element): boolean => {
    const hidden = el.closest("[hidden]");
    return !hidden || hidden === panel;
  };
  // Folds the query opened, closed again on the next query.
  const opened = new Set<HTMLDetailsElement>();

  // Read at query time, so lists that render after the panel opens are found too.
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

  function apply(): void {
    for (const fold of opened) if (!fold.contains(document.activeElement)) fold.open = false;
    opened.clear();
    const terms = input.value.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matched = new Set<Element>();
    for (const tab of tabs) {
      const badge = tab.querySelector<HTMLElement>(".yui-tab__count")!;
      const panel = root.querySelector(`#${tab.getAttribute("aria-controls")}`);
      if (terms.length === 0 || !panel) {
        badge.hidden = true;
        tab.classList.remove("is-dim");
        continue;
      }
      const matches = [...panel.querySelectorAll(ROWS)].filter((row) => {
        const text = rowText(row, panel);
        return text !== "" && terms.every((term) => text.includes(term));
      });
      for (const row of matches) {
        matched.add(row);
        for (
          let fold = row.closest("details");
          fold;
          fold = fold.parentElement?.closest("details") ?? null
        ) {
          if (fold.open) continue;
          fold.open = true;
          opened.add(fold);
        }
      }
      badge.textContent = String(matches.length);
      badge.hidden = false;
      tab.classList.toggle("is-dim", matches.length === 0);
    }
    const previous = new Set(root.querySelectorAll(".is-match"));
    const changes: [Element, boolean][] = [];
    for (const row of previous) if (!matched.has(row)) changes.push([row, false]);
    for (const row of matched) if (!previous.has(row)) changes.push([row, true]);
    if (changes.length === 0) return;
    // React rows render `.is-match` from state; flush so the DOM is current when the event returns.
    flushSync(() => {
      for (const [row, isMatch] of changes) setRowMatch(row, isMatch);
    });
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || input.value === "") return;
    // The query clears first; the next Escape reaches the panel.
    e.stopPropagation();
    input.value = "";
    apply();
  }

  input.addEventListener("input", apply);
  input.addEventListener("keydown", handleKeydown);
  return () => {
    input.removeEventListener("input", apply);
    input.removeEventListener("keydown", handleKeydown);
  };
}
