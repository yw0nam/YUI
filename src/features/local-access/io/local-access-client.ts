/** The webview side of the local access store, split by window capability. */

import { invoke } from "@tauri-apps/api/core";
import type {
  ActivateDroppedResult,
  DroppedItem,
  LocalAccessDecision,
  LocalAccessOutcome,
  LocalAccessSnapshot,
  LocalOpResponse,
} from "../../../contract";
import { createSnapshotFeed, type SnapshotFeed } from "../../../io/snapshot-feed/snapshot-feed";
import { isTauri } from "../../../tauri-env";

const NOT_RUNNING: LocalOpResponse = {
  status: "error",
  message: "error: local access is only available in the desktop app",
};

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
  writeFile(
    presetId: string,
    path: string,
    content: string,
    why?: string,
  ): Promise<LocalOpResponse>;
  editFile(
    presetId: string,
    path: string,
    oldString: string,
    newString: string,
    why?: string,
  ): Promise<LocalOpResponse>;
  exec(
    presetId: string,
    callId: string,
    command: string,
    cwd: string,
    timeoutMs?: number,
    why?: string,
    once?: string,
  ): Promise<LocalOpResponse>;
  cancelExec(callId: string): Promise<void>;
  wait(requestId: string): Promise<LocalAccessOutcome>;
  cancel(requestId: string): Promise<void>;
  clearPreset(presetId: string): Promise<void>;
  /** The window's recorded drop, taken once when the drop event fires. */
  takeDropped(presetId: string): Promise<DroppedItem[]>;
  /** Activates the sent tokens all-or-nothing; unknown tokens come back unattached. */
  activateDropped(presetId: string, tokens: string[]): Promise<ActivateDroppedResult>;
  /** Invalidates unsent tokens: ×, an over-cap refusal, Stop, Start fresh and a hidden unified window. */
  discardDropped(tokens: string[]): Promise<void>;
}

export interface SettingsLocalAccessClient extends SnapshotFeed<LocalAccessSnapshot> {
  takeBack(id: string): Promise<void>;
  takeBackAll(): Promise<void>;
  clearPreset(presetId: string): Promise<void>;
}

export type LocalAccessAnswer = (
  requestId: string,
  decision: LocalAccessDecision,
  note?: string,
) => Promise<void>;

async function call<T = void>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  return isTauri() ? await invoke<T>(command, args) : undefined;
}

async function operation(command: string, args: Record<string, unknown>): Promise<LocalOpResponse> {
  return (await call<LocalOpResponse>(command, args)) ?? NOT_RUNNING;
}

/** Pet-window commands: read, search, write, edit, exec, wait/cancel pending requests, and clear a preset on reset. */
export function createPetLocalAccessClient(): PetLocalAccessClient {
  return {
    readFile: (presetId, path, offset, limit, why) =>
      operation("local_read_file", {
        presetId,
        path,
        ...(offset === undefined ? {} : { offset }),
        ...(limit === undefined ? {} : { limit }),
        ...(why === undefined ? {} : { why }),
      }),
    searchFiles: (presetId, path, query, regex, why) =>
      operation("local_search_files", {
        presetId,
        path,
        query,
        ...(regex === undefined ? {} : { regex }),
        ...(why === undefined ? {} : { why }),
      }),
    writeFile: (presetId, path, content, why) =>
      operation("local_write_file", {
        presetId,
        path,
        content,
        ...(why === undefined ? {} : { why }),
      }),
    editFile: (presetId, path, oldString, newString, why) =>
      operation("local_edit_file", {
        presetId,
        path,
        oldString,
        newString,
        ...(why === undefined ? {} : { why }),
      }),
    exec: (presetId, callId, command, cwd, timeoutMs, why, once) =>
      operation("local_exec", {
        presetId,
        callId,
        command,
        cwd,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...(why === undefined ? {} : { why }),
        ...(once === undefined ? {} : { once }),
      }),
    cancelExec: async (callId) => void (await call("local_exec_cancel", { callId })),
    wait: async (requestId) =>
      (await call<LocalAccessOutcome>("local_access_wait", { requestId })) ?? {
        outcome: "stopped",
      },
    cancel: async (requestId) => void (await call("local_access_cancel", { requestId })),
    clearPreset: async (presetId) => void (await call("local_access_clear_preset", { presetId })),
    takeDropped: async (presetId) =>
      (await call<DroppedItem[]>("local_access_take_dropped", { presetId })) ?? [],
    activateDropped: async (presetId, tokens) =>
      (await call<ActivateDroppedResult>("local_access_activate_dropped", {
        presetId,
        tokens,
      })) ?? {
        outcome: "unknown",
        tokens,
      },
    discardDropped: async (tokens) => void (await call("local_access_discard_dropped", { tokens })),
  };
}

/** Settings-window client: live folder access snapshot feed, take-back commands, and preset clear. */
export function createSettingsLocalAccessClient(): SettingsLocalAccessClient {
  return {
    ...createSnapshotFeed<LocalAccessSnapshot>("local-access-snapshot", "local_access_snapshot"),
    takeBack: async (id) => void (await call("local_access_take_back", { id })),
    takeBackAll: async () => void (await call("local_access_take_back_all")),
    clearPreset: async (presetId) => void (await call("local_access_clear_preset", { presetId })),
  };
}

/** Ask-window answer command: answers a pending access request directly in Rust. */
export function createLocalAccessAnswer(): LocalAccessAnswer {
  return async (requestId, decision, note) =>
    void (await call("local_access_answer", {
      requestId,
      decision,
      ...(note === undefined ? {} : { note }),
    }));
}
