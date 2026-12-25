import type { ScreenRect } from "../../../src/contract";
import type { ScreenWindow } from "../../../src/io/window/geometry/screen-geometry";

/** What the box asks of the renderer while its element is parked. */
export interface BoxView {
  setViewWindow(view: { x: number; y: number; width: number; height: number } | null): void;
}

export type Box = Pick<ScreenWindow, "frame" | "moveTo" | "setFrame"> & {
  rect(): ScreenRect;
  /** Parks the element over `area`; moveTo then moves her view window inside it. */
  park(area: ScreenRect, renderer: BoxView): void;
  /** Puts the element back on her own place and clears the view window. */
  unpark(): void;
};

export function createBox(el: HTMLElement, first: ScreenRect): Box {
  let current: ScreenRect = { ...first };
  const write = (rect: ScreenRect): void => {
    current = { ...rect };
    el.style.width = `${rect.width}px`;
    el.style.height = `${rect.height}px`;
    el.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  };
  write(first);
  return {
    async frame() {
      return { ...current };
    },
    async moveTo(x, y) {
      write({ ...current, x, y });
    },
    async setFrame(rect) {
      write(rect);
    },
    rect() {
      return { ...current };
    },
    park(area, renderer) {
      void area;
      void renderer;
    },
    unpark() {},
  };
}
