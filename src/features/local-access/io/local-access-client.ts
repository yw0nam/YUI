/** The webview side of the local access store: session grants, inspectable drops, and local operations. */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AttachedFileContext,
  DroppedInspectItem,
  LocalAccessGrantRow,
  LocalAccessScope,
  LocalAccessSnapshot,
  LocalOpResponse,
} from "../../../contract/local-access";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("local-access-client");

/** A local operation the webview asked for outside the desktop app, where no shell answers it. */
const NOT_RUNNING: LocalOpResponse = {
  status: "error",
  message: "local access is only available in the desktop app",
};

export interface LocalAccessClient {
  /** Names the dropped paths, keeping only those on disk and the folder or file kind they are. */
  inspectDropped(paths: string[]): Promise<DroppedInspectItem[]>;
  /** Grants read for the dropped paths, and names what it attached for this turn. */
  grantDropped(presetId: string, paths: string[]): Promise<AttachedFileContext[]>;
  /** Grants a folder read, or read and write, for the preset's session. */
  grantFolder(presetId: string, folderPath: string, scope: LocalAccessScope): Promise<void>;
  /** Grants non-interactive commands for the preset's session. */
  grantExec(presetId: string): Promise<void>;
  /** Every active session grant. */
  list(): Promise<LocalAccessGrantRow[]>;
  takeBack(id: string): Promise<void>;
  takeBackAll(): Promise<void>;
  /** Clears every grant of one preset, and cancels its running commands. */
  clearPreset(presetId: string): Promise<void>;
  readFile(
    presetId: string,
    path: string,
    offset?: number,
    limit?: number,
  ): Promise<LocalOpResponse>;
  writeFile(presetId: string, path: string, content: string): Promise<LocalOpResponse>;
  editFile(
    presetId: string,
    path: string,
    oldString: string,
    newString: string,
  ): Promise<LocalOpResponse>;
  searchFiles(
    presetId: string,
    path: string,
    query: string,
    regex?: boolean,
  ): Promise<LocalOpResponse>;
  exec(
    presetId: string,
    callId: string,
    command: string,
    cwd: string,
    timeoutMs?: number,
  ): Promise<LocalOpResponse>;
  cancelExec(callId: string): Promise<void>;
  /** Calls `cb` with every active session grant row the shell emits; returns its unsubscribe. */
  onSnapshot(cb: (snapshot: LocalAccessSnapshot) => void): () => void;
}

/** Runs `command` under Tauri; off Tauri it does nothing and resolves undefined. */
async function call<T = void>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  return isTauri() ? await invoke<T>(command, args) : undefined;
}

async function operation(command: string, args: Record<string, unknown>): Promise<LocalOpResponse> {
  return (await call<LocalOpResponse>(command, args)) ?? NOT_RUNNING;
}

export function createLocalAccessClient(): LocalAccessClient {
  return {
    inspectDropped: async (paths) =>
      (await call<DroppedInspectItem[]>("local_access_inspect_dropped", { paths })) ?? [],
    grantDropped: async (presetId, paths) => {
      const items =
        (await call<{ kind: "file" | "folder"; path: string }[]>("local_access_grant_dropped", {
          presetId,
          paths,
        })) ?? [];
      return items.map(({ kind, path }) => ({ kind, path }));
    },
    grantFolder: async (presetId, folderPath, scope) =>
      void (await call("local_access_grant_folder", { presetId, folderPath, scope })),
    grantExec: async (presetId) => void (await call("local_access_grant_exec", { presetId })),
    list: async () => (await call<LocalAccessGrantRow[]>("local_access_list")) ?? [],
    takeBack: async (id) => void (await call("local_access_take_back", { grantId: id })),
    takeBackAll: async () => void (await call("local_access_take_back_all")),
    clearPreset: async (presetId) => void (await call("local_access_clear_preset", { presetId })),
    readFile: (presetId, path, offset, limit) =>
      operation("local_read_file", {
        presetId,
        path,
        ...(offset === undefined ? {} : { offset }),
        ...(limit === undefined ? {} : { limit }),
      }),
    writeFile: (presetId, path, content) =>
      operation("local_write_file", { presetId, path, content }),
    editFile: (presetId, path, oldString, newString) =>
      operation("local_edit_file", { presetId, path, oldString, newString }),
    searchFiles: (presetId, path, query, regex) =>
      operation("local_search_files", {
        presetId,
        path,
        query,
        ...(regex === undefined ? {} : { regex }),
      }),
    exec: (presetId, callId, command, cwd, timeoutMs) =>
      operation("local_exec", {
        presetId,
        callId,
        command,
        cwd,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      }),
    cancelExec: async (callId) => void (await call("local_exec_cancel", { callId })),
    onSnapshot(cb) {
      if (!isTauri()) return () => {};
      let stopped = false;
      let unlisten: (() => void) | undefined;
      void listen<LocalAccessSnapshot>("local-access-snapshot", (event) => cb(event.payload)).then(
        (stop) => {
          if (stopped) stop();
          else unlisten = stop;
        },
        (err) => log.warn("snapshot.listen_failed", { error: String(err) }),
      );
      return () => {
        stopped = true;
        unlisten?.();
      };
    },
  };
}
