/** The one owner of what a lull is. */

export interface Lull {
  subscribe(cb: () => void): () => void;
  idleTick(idleMs: number | null): void;
  focusEnded(): void;
  isInLull(): boolean;
  dispose(): void;
}

export function createLull(_deps: {
  presentMaxIdleMs: () => number;
  now?: () => number;
}): Lull {
  return {
    subscribe: () => () => {},
    idleTick: () => {},
    focusEnded: () => {},
    isInLull: () => false,
    dispose: () => {},
  };
}
