/**
 * The unified chat window's head row — the recipient picker: one radio chip per open character (its
 * face, its name, a dot for the state of its line), one for everyone, a grip, and the window's ×
 * button. The grip and the row's empty space are the window's drag handle.
 */

import { createElement } from "react";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { getLocale, subscribe as subscribeLocale } from "../../../ui/i18n";
import { createDrawStore } from "../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../ui/react-root/mount-react-root";
import { type CastChipsDraw, CastChipsView } from "./cast-chips-view";
import type { Mention } from "./targets";

/** talk: its line holds the box; think: its turn runs or its line waits for the box. */
export type CastState = "talk" | "think" | "idle";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export interface CastChips {
  /** checked: the recipient the row names; undefined checks no chip. allowed: the chips left enabled, every one without it. */
  render(
    cast: readonly PresetEntry[],
    stateOf: (id: string) => CastState,
    checked: Mention | undefined,
    allowed?: (mention: Mention) => boolean,
  ): void;
  dispose(): void;
}

export function createCastChips(deps: {
  mount: HTMLElement;
  onClose: () => void;
  startDragging: () => void;
  onPick: (id: Mention) => void;
  /** A click's pick moves on to the field; a key's stays on the row. */
  focusField: () => void;
}): CastChips {
  const row = document.createElement("div");
  row.className = "yui-uc__cast";
  const draw = createDrawStore<CastChipsDraw>({
    cast: [],
    states: {},
    checked: undefined,
    allowed: undefined,
    locale: getLocale(),
  });
  const view = mountReactRoot(row, createElement(CastChipsView, { store: draw }), {
    name: "cast-chips",
  });
  deps.mount.append(row);

  const chips = row.querySelector<HTMLElement>(".yui-uc__chips")!;
  const close = row.querySelector<HTMLButtonElement>(".yui-uc__close")!;

  const unsubscribeLocale = subscribeLocale((locale) => draw.set({ locale }));

  const radios = (): HTMLButtonElement[] => [
    ...chips.querySelectorAll<HTMLButtonElement>("[role=radio]"),
  ];
  const focusChip = (id: string | undefined): void =>
    radios()
      .find((r) => r.dataset.id === id)
      ?.focus();

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    deps.startDragging();
  };
  const onClick = (e: MouseEvent): void => {
    const id = (e.target as Element).closest<HTMLElement>("[role=radio]")?.dataset.id;
    if (id === undefined) return;
    deps.onPick(id);
    deps.focusField();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const all = radios().filter((r) => !r.disabled);
    const at = all.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? all.length - 1
          : Object.hasOwn(STEP, e.key)
            ? (at + STEP[e.key]! + all.length) % all.length
            : null;
    if (next === null) return;
    e.preventDefault();
    const id = all[next]!.dataset.id!;
    deps.onPick(id);
    focusChip(id);
  };
  row.addEventListener("pointerdown", onPointerDown);
  chips.addEventListener("click", onClick);
  chips.addEventListener("keydown", onKeyDown);
  close.addEventListener("click", deps.onClose);

  return {
    render(cast, stateOf, checked, allowed) {
      const focused = chips.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).dataset.id
        : undefined;
      const states: Record<string, CastState> = {};
      for (const entry of cast) states[entry.id] = stateOf(entry.id);
      draw.set({ cast, states, checked, allowed });
      // A chip that left the cast hands focus to the tab stop.
      if (focused !== undefined) {
        const all = radios();
        const stop = all.find((r) => r.dataset.id === checked) ?? all[0];
        (all.find((r) => r.dataset.id === focused) ?? stop)?.focus();
      }
    },
    dispose() {
      unsubscribeLocale();
      row.removeEventListener("pointerdown", onPointerDown);
      chips.removeEventListener("click", onClick);
      chips.removeEventListener("keydown", onKeyDown);
      close.removeEventListener("click", deps.onClose);
      view.unmount();
      row.remove();
    },
  };
}
