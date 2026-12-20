export interface RefusedShortcut {
  get(): string | null;
  set(value: string | null): void;
  subscribe(cb: (value: string | null) => void): () => void;
}

export function createRefusedShortcut(): RefusedShortcut {
  return {
    get: () => null,
    set: () => {},
    subscribe: () => () => {},
  };
}

export function publishRefusedShortcut(_deps: unknown): () => void {
  return () => {};
}

export function createMirroredRefusedShortcut(_deps: unknown) {
  return {
    get: (): string | null => null,
    subscribe: (_cb: (value: string | null) => void): (() => void) => () => {},
    refresh: (): void => {},
    dispose: (): void => {},
  };
}