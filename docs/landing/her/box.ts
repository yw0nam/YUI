import type { ScreenRect } from "../../../src/contract";
import type { ScreenWindow } from "../../../src/io/window/geometry/screen-geometry";

export type Box = Pick<ScreenWindow, "frame" | "moveTo" | "setFrame"> & {
  rect(): ScreenRect;
};

export function createBox(_el: HTMLElement, first: ScreenRect): Box {
  return {
    async frame() {
      return { ...first };
    },
    async moveTo() {},
    async setFrame() {},
    rect() {
      return { ...first };
    },
  };
}
