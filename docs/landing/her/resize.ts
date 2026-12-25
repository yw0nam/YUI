import type { Box } from "./box";
import type { Entrance } from "./entrance";

export interface ResizeDeps {
  box: Box;
  size(): { width: number; height: number };
  body: { resized(): void };
  renderer: { setViewWindow(view: null): void };
  entrance(): Entrance | null;
  /** Ends a running climb and unparks her; true when one was running. */
  endClimb(): Promise<boolean>;
  /** Seats her on the browser as it is now. */
  seatOnBrowser(): Promise<void>;
  /** Stops a running fall so she lands once the page is laid out again; true when she was falling. */
  freezeFall(): boolean;
  /** Whether she is sitting on the browser. */
  seated(): boolean;
  browser: {
    placed(): boolean;
    /** Whether the visitor has moved the browser since it was placed. */
    moved(): boolean;
    /** Places the browser beside her on the new page. */
    place(): void;
    /** Cuts the browser to the page. */
    cut(): void;
  };
  layout(): void;
}

/** Resizes her on the page: ends a climb or fall, places the browser, sizes her box and seats or lands her, then lays out. */
export async function resizeHer(deps: ResizeDeps): Promise<void> {
  const running = deps.entrance();
  if (running) {
    running.stop.abort();
    await running.done;
  }
  const climbing = await deps.endClimb();
  deps.freezeFall();
  const seated = deps.seated();
  if (deps.browser.placed()) {
    if (!deps.browser.moved()) deps.browser.place();
    deps.browser.cut();
  }
  const { width, height } = deps.size();
  const { x, y } = deps.box.rect();
  await deps.box.setFrame({ x, y, width, height });
  if (climbing || seated) await deps.seatOnBrowser();
  else deps.body.resized();
  deps.renderer.setViewWindow(null);
  deps.layout();
}
