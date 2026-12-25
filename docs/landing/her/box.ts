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
  /** Where her canvas stands on the page: the parked area while parked, else her own place. */
  origin(): { x: number; y: number };
};

export function createBox(el: HTMLElement, first: ScreenRect): Box {
  let current: ScreenRect = { ...first };
  let parked: { area: ScreenRect; renderer: BoxView } | null = null;
  const place = (rect: ScreenRect): void => {
    el.style.width = `${rect.width}px`;
    el.style.height = `${rect.height}px`;
    el.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  };
  const show = (): void => {
    if (!parked) return;
    parked.renderer.setViewWindow({
      x: current.x - parked.area.x,
      y: current.y - parked.area.y,
      width: current.width,
      height: current.height,
    });
  };
  const write = (rect: ScreenRect): void => {
    current = { ...rect };
    place(parked ? parked.area : current);
    show();
  };
  place(first);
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
      parked = { area: { ...area }, renderer };
      place(parked.area);
      show();
    },
    unpark() {
      const old = parked;
      if (!old) return;
      parked = null;
      place(current);
      old.renderer.setViewWindow(null);
    },
    origin() {
      return parked ? { x: parked.area.x, y: parked.area.y } : { x: current.x, y: current.y };
    },
  };
}
