/** Placeholder so the store's tests reach their assertions; the store lands in the next commit. */

export type TtsParamsSettings = Record<string, Record<string, number>>;

export function createTtsParamsSettings() {
  return {
    get: (): TtsParamsSettings => ({}),
    current: (): Readonly<TtsParamsSettings> => ({}),
    setParam: () => {},
    resetProvider: () => {},
    reloadFromStorage: () => {},
    subscribe: () => () => {},
    dispose: () => {},
  };
}
