import type { Box } from "./box";

export interface RunningEntrance {
  stop: AbortController;
  done: Promise<void>;
}

export interface ResizeDeps {
  box: Box;
  size(): { width: number; height: number };
  body: { resized(): void };
  renderer: { setViewWindow(view: null): void };
  entrance(): RunningEntrance | null;
}

/** Resizes her box at the new page size once any playing Entrance has stopped. */
export function resizeHer(deps: ResizeDeps): void {
  const apply = () => {
    const { width, height } = deps.size();
    const { x, y } = deps.box.rect();
    void deps.box.setFrame({ x, y, width, height });
    deps.body.resized();
    deps.renderer.setViewWindow(null);
  };
  const running = deps.entrance();
  if (!running) {
    apply();
    return;
  }
  running.stop.abort();
  void running.done.then(apply);
}
