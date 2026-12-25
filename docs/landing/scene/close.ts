import type { Her } from "./her";
import { layout } from "./layout";
import { createQuit } from "./quit";
import { resized as browserResized } from "./window";

export type QuitHandle = ReturnType<typeof createQuit>;

export interface Close {
  /** The Quit button and her close-up. */
  quit: QuitHandle;
  /** The story's Quit port: takes the button, looks up and gives it back. */
  port: { take(): Promise<void>; lookUp(): void; giveBack(): Promise<void> };
  /** Re-lays the page around her as she is now. */
  relayout(): void;
  /** The page changed size: while she is close the browser and then the close-up, else her own resize; then the layout. */
  resized(): Promise<void>;
}

/** Owns her close-up at Quit, the page's layout around her and the resize order. */
export function createClose(her: Her | null): Close {
  /** Her own resizes; she comes close from the place they leave her at. */
  let settling: Promise<unknown> = Promise.resolve();
  const settled = async () => {
    let last: typeof settling;
    do {
      last = settling;
      await last;
    } while (last !== settling);
  };
  const quit: QuitHandle = her
    ? createQuit({ renderer: her.renderer, box: her.box, settled })
    : {
        isClose: () => false,
        resized() {},
        offer() {},
        withdraw() {},
        pressed: () => new Promise<void>(() => {}),
        async take() {},
        lookUp() {},
        async giveBack() {},
      };
  const relayout = () => {
    const info = her?.layoutInfo() ?? null;
    layout(info && quit.isClose() ? { ...info, where: "close" } : info);
  };
  const resized = async () => {
    if (quit.isClose()) {
      browserResized();
      quit.resized();
    } else if (her) {
      settling = Promise.all([settling, her.resized()]);
      await settling;
    }
    relayout();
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
        await quit.take();
        relayout();
      },
      lookUp() {
        quit.lookUp();
      },
      async giveBack() {
        await quit.giveBack();
        relayout();
      },
    },
  };
}
