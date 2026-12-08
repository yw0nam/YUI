/** The webview side of the local access store, split by window capability. */

import type {
  LocalAccessOutcome,
  LocalAccessSnapshot,
  LocalOpResponse,
} from "../../../contract";
import type { SnapshotFeed } from "../../../io/snapshot-feed/snapshot-feed";

export interface PetLocalAccessClient {
  readFile(
    presetId: string,
    path: string,
    offset?: number,
    limit?: number,
    why?: string,
  ): Promise<LocalOpResponse>;
  searchFiles(
    presetId: string,
    path: string,
    query: string,
    regex?: boolean,
    why?: string,
  ): Promise<LocalOpResponse>;
  wait(requestId: string): Promise<LocalAccessOutcome>;
  cancel(requestId: string): Promise<void>;
  clearPreset(presetId: string): Promise<void>;
}

export interface SettingsLocalAccessClient extends SnapshotFeed<LocalAccessSnapshot> {
  takeBack(id: string): Promise<void>;
  takeBackAll(): Promise<void>;
  clearPreset(presetId: string): Promise<void>;
}

export type LocalAccessAnswer = (requestId: string, allow: boolean, note?: string) => Promise<void>;

export function createPetLocalAccessClient(): PetLocalAccessClient {
  return {
    readFile: async () => ({ status: "error", message: "error: not implemented" }),
    searchFiles: async () => ({ status: "error", message: "error: not implemented" }),
    wait: async () => ({ outcome: "stopped" }),
    cancel: async () => {},
    clearPreset: async () => {},
  };
}

export function createSettingsLocalAccessClient(): SettingsLocalAccessClient {
  return {
    snapshot: () => null,
    subscribe: () => () => {},
    dispose: () => {},
    takeBack: async () => {},
    takeBackAll: async () => {},
    clearPreset: async () => {},
  };
}

export function createLocalAccessAnswer(): LocalAccessAnswer {
  return async () => {};
}
