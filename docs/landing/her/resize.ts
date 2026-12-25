import type { Box } from "./box";

export interface RunningEntrance {
  stop: AbortController;
  done: Promise<void>;
}

export interface ResizeDeps {
  box: Box;
  size(): { width: number; height: number };
  body: { resized(): void };
  entrance(): RunningEntrance | null;
}

export function resizeHer(_deps: ResizeDeps): void {}
