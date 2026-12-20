import type { PersistedStorage } from "../persisted-store";

export interface PushToTalkSettings {
  accelerator: string | null;
}

export type PushToTalkStorage = PersistedStorage<PushToTalkSettings>;

export function createPushToTalkSettings(_opts?: { storage?: PushToTalkStorage }) {
  return {
    get: (): string | null => undefined as never,
    set(_accelerator: string): void {},
    subscribe(_cb: (settings: PushToTalkSettings) => void): () => void {
      return () => {};
    },
    reloadFromStorage(): void {},
    dispose(): void {},
  };
}

export type PushToTalkSettingsStore = ReturnType<typeof createPushToTalkSettings>;

export function mergePushToTalk(_bundled: string, _stored: string | null): string {
  return undefined as never;
}

export function localStoragePushToTalkStorage(_key = "yui.push-to-talk"): PushToTalkStorage {
  return {
    load: () => null,
    save: () => {},
  };
}