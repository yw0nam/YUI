import type { Her } from "./her";
import { layout } from "./layout";
import { createQuit } from "./quit";

export type QuitHandle = ReturnType<typeof createQuit>;

export interface Close {
  /** The Quit button and her close-up. */
  quit: QuitHandle;
  /** The story's Quit port: takes the button, looks up and gives it back. */
  port: { take(): Promise<void>; lookUp(): void; giveBack(): Promise<void> };
  /** Re-lays the page around her as she is now. */
  relayout(): void;
  /** The page changed size: the close-up if it has her, else her resize, then the layout. */
  resized(): Promise<void>;
}

/** Owns her close-up at Quit, the page's layout around her and the resize order. */
export function createClose(her: Her | null): Close {
  const quit: QuitHandle = her
    ? createQuit({ renderer: her.renderer, box: her.box })
    : {
        resized: () => false,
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
  const resized = async () => {
    if (close) {
      if (quit.resized()) {
        relayout();
        return;
      }
      close = false;
    }
    if (her) await her.resized();
    else relayout();
  };
  her?.renderer.onTick(() => relayout());
  addEventListener("resize", () => void resized());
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
