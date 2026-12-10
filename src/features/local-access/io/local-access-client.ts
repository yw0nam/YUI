/** The webview side of the local access store, split by window capability. */

import { invoke } from "@tauri-apps/api/core";
import type {
  ActivateDroppedResult,
  AllCommandsState,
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
  readFile(path: string, offset?: number, limit?: number, why?: string): Promise<LocalOpResponse>;
  searchFiles(path: string, query: string, regex?: boolean, why?: string): Promise<LocalOpResponse>;
  writeFile(path: string, content: string, why?: string): Promise<LocalOpResponse>;
  editFile(
    path: string,
    oldString: string,
    newString: string,
    why?: string,
  ): Promise<LocalOpResponse>;
  exec(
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
  clearCaller(): Promise<void>;
  /** The window's recorded drop, taken once when the drop event fires. */
  takeDropped(): Promise<DroppedItem[]>;
  /** Activates the sent tokens all-or-nothing; unknown tokens come back unattached. */
  activateDropped(tokens: string[]): Promise<ActivateDroppedResult>;
  /** Invalidates unsent tokens: ×, an over-cap refusal, Stop, Start fresh and a hidden unified window. */
  discardDropped(tokens: string[]): Promise<void>;
  /** Live feed of whether Allow all commands is on for `presetId` (initial read + snapshot events). */
  allCommandsFeed(presetId: string): SnapshotFeed<AllCommandsState>;
  /** Turns off Allow all commands for this window's preset. */
  turnOffAllCommands(): Promise<void>;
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

/** Pet-window commands: read, search, write, edit, exec, wait/cancel pending requests, and clear the caller's own preset on reset. */
export function createPetLocalAccessClient(): PetLocalAccessClient {
  return {
    readFile: (path, offset, limit, why) =>
      operation("local_read_file", {
        path,
        ...(offset === undefined ? {} : { offset }),
        ...(limit === undefined ? {} : { limit }),
        ...(why === undefined ? {} : { why }),
      }),
    searchFiles: (path, query, regex, why) =>
      operation("local_search_files", {
        path,
        query,
        ...(regex === undefined ? {} : { regex }),
        ...(why === undefined ? {} : { why }),
      }),
    writeFile: (path, content, why) =>
      operation("local_write_file", {
        path,
        content,
        ...(why === undefined ? {} : { why }),
      }),
    editFile: (path, oldString, newString, why) =>
      operation("local_edit_file", {
        path,
        oldString,
        newString,
        ...(why === undefined ? {} : { why }),
      }),
    exec: (callId, command, cwd, timeoutMs, why, once) =>
      operation("local_exec", {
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
    clearCaller: async () => void (await call("local_access_clear_caller")),
    takeDropped: async () => (await call<DroppedItem[]>("local_access_take_dropped")) ?? [],
    activateDropped: async (tokens) =>
      (await call<ActivateDroppedResult>("local_access_activate_dropped", {
        tokens,
      })) ?? {
        outcome: "unknown",
        tokens,
      },
    discardDropped: async (tokens) => void (await call("local_access_discard_dropped", { tokens })),
    allCommandsFeed: (presetId) =>
      createSnapshotFeed<AllCommandsState, LocalAccessSnapshot>(
        "local-access-snapshot",
        "local_access_all_commands",
        (snapshot) => ({
          revision: snapshot.revision,
          on: snapshot.all_commands.some((row) => row.preset_id === presetId),
        }),
      ),
    turnOffAllCommands: async () => void (await call("local_access_all_commands_off")),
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
