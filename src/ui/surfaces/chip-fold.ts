/** The chip column's "+N" button: counts the folded rows and, pressed, shows them until Collapse, Escape, a press outside the column or the window losing focus. */

import { createElement } from "react";
import { t } from "../i18n";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { type ChipFoldDraw, ChipFoldView } from "./chip-fold-view";

export interface ChipFold {
  el: HTMLButtonElement;
  isOpen(): boolean;
  /** Draws "+N" for `folded` rows, or Collapse while open; hidden at 0. `urgent` leads "+N" with the urgent dot. */
  render(state: { folded: number; urgent: boolean }): void;
  /** Folds the rows back without calling `onChange`. */
  close(): void;
  dispose(): void;
}

export function createChipFold({
  onChange,
  onWindowBlur,
}: {
  /** Called when a press, Escape, a press outside or the window losing focus opens or closes it. */
  onChange: () => void;
  /** Calls `onBlur` each time the window loses focus; resolves to the unlisten. */
  onWindowBlur: (onBlur: () => void) => Promise<() => void>;
}): ChipFold {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "yui-floating-chip yui-chip-column__fold";
  el.hidden = true;
  const draw = createDrawStore<ChipFoldDraw>({ dot: false, label: "" });
  const view = mountReactRoot(el, createElement(ChipFoldView, { store: draw }), {
    name: "chip-fold",
  });
  let open = false;

  function foldBack(): void {
    if (!open) return;
    open = false;
    onChange();
  }

  el.addEventListener("click", () => {
    open = !open;
    onChange();
  });
  // The button's parent is its column.
  const inColumn = (node: Node | null): boolean => el.parentElement?.contains(node) ?? false;
  function onKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || !open) return;
    foldBack();
    if (inColumn(document.activeElement)) el.focus({ preventScroll: true });
  }
  function onPointerDown(e: PointerEvent): void {
    if (!inColumn(e.target as Node)) foldBack();
  }
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onPointerDown, true);
  const unlistenBlur = onWindowBlur(foldBack).catch(() => () => {});

  return {
    el,
    isOpen: () => open,
    render({ folded, urgent }) {
      el.hidden = folded === 0;
      const dotted = urgent && !open;
      el.classList.toggle("yui-sigchip--urgent", dotted);
      draw.set({
        dot: dotted,
        label: open ? t("sigchip.collapse") : t("sigchip.more", { n: folded }),
      });
      el.setAttribute(
        "aria-label",
        open ? t("sigchip.collapse") : t("sigchip.more_aria", { n: folded }),
      );
      el.setAttribute("aria-expanded", String(open));
    },
    close() {
      open = false;
    },
    dispose() {
      open = false;
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      void unlistenBlur.then((unlisten) => unlisten());
      view.unmount();
      el.remove();
    },
  };
}
