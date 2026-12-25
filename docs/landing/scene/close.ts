import type { Her } from "./her";
import { layout } from "./layout";
import { createQuit } from "./quit";
import { resized as windowResized } from "./window";

export type QuitHandle = ReturnType<typeof createQuit>;

export interface Close {
  /** The Quit button and her close-up. */
  quit: QuitHandle;
  /** The story's Quit port: takes the button, looks up and gives it back. */
  port: { take(): Promise<void>; lookUp(): void; giveBack(): Promise<void> };
  /** Re-lays the page around her as she is now. */
  relayout(): void;
  /** The page changed size: the browser first, then the close-up or her, then the layout. */
  resized(): void;
}

/** Owns her close-up at Quit, the page's layout around her and the resize order. */
export function createClose(her: Her | null): Close {
  const quit: QuitHandle = her
    ? createQuit({ renderer: her.renderer, box: her.box })
    : {
        resized() {},
        offer() {},
        withdraw() {},
        pressed: () => new Promise<void>(() => {}),
        async take() {},
        lookUp() {},
        async giveBack() {},
      };
  let close = false;
  const relayout = () => {
    const info = her?.layoutInfo() ?? null;
    layout(info ? { ...info, where: close ? "close" : info.where } : null);
  };
  const resized = () => {
    windowResized();
    if (close) quit.resized();
    else her?.resized();
    relayout();
  };
  her?.renderer.onTick(() => relayout());
  addEventListener("resize", resized);
  relayout();
  return {
    quit,
    relayout,
    resized,
    port: {
      async take() {
        close = true;
        await quit.take();
        relayout();
      },
      lookUp() {
        quit.lookUp();
      },
      async giveBack() {
        await quit.giveBack();
        close = false;
        relayout();
      },
    },
  };
}
