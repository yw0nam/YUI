import type { Box } from "./box";
import type { Climb } from "./climb";
import type { Entrance } from "./entrance";
import { refitted } from "./refit";

export interface ResizeDeps {
  box: Box;
  size(): { width: number; height: number };
  body: { resized(): void };
  renderer: { setViewWindow(view: null): void };
  entrance(): Entrance | null;
  climb: Pick<Climb, "end" | "seat">;
  /** The browser takes its size and place on the new page. */
  browserResized(): void;
  layout(): void;
  /** Settles when her canvas has taken the size of her box. */
  refitted?(): Promise<void>;
}

/** Puts her on a page of a new size: what she is doing ends, the browser takes its place, then she takes hers beside or on it. */
export async function resizeHer(deps: ResizeDeps): Promise<void> {
  const running = deps.entrance();
  if (running) {
    running.stop.abort();
    await running.done;
  }
  await deps.climb.end();
  deps.browserResized();
  const { width, height } = deps.size();
  const { x, y } = deps.box.rect();
  await deps.box.setFrame({ x, y, width, height });
  deps.renderer.setViewWindow(null);
  // Her measures come from her canvas, which takes its new size a frame later.
  await (deps.refitted ?? refitted)();
  if (!(await deps.climb.seat())) deps.body.resized();
  deps.layout();
}
