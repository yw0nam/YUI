import type { ScreenRect } from "../../../src/contract";
import type { ScreenWindow } from "../../../src/io/window/geometry/screen-geometry";

export type Box = Pick<ScreenWindow, "frame" | "moveTo" | "setFrame"> & {
  rect(): ScreenRect;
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
  };
}
