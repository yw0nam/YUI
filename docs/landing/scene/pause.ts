type PauseListener = (paused: boolean) => void;

export function isPaused(): boolean {
  return false;
}

export function setPaused(_paused: boolean): void {}

export function onPause(_listener: PauseListener): () => void {
  return () => {};
}
