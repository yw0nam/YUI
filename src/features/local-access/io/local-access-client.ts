/** The webview side of the local access store: session grants, inspectable drops, and local operations. */

import type {
  DroppedInspectItem,
  LocalAccessGrantRow,
  LocalAccessScope,
  LocalOpResponse,
} from "../../../contract/local-access";

export interface LocalAccessClient {
  /** The files and folders the OS dropped on this window, as read-only pills name them. */
  inspectDropped(): Promise<DroppedInspectItem[]>;
  /** Grants read for the dropped paths, clearing them from the window's pending drops. */
  grantDropped(presetId: string, paths: string[]): Promise<void>;
  /** Grants a folder read, or read and write, for the preset's session. */
  grantFolder(presetId: string, folderPath: string, scope: LocalAccessScope): Promise<void>;
  /** Grants non-interactive commands for the preset's session. */
  grantExec(presetId: string, folderPath: string): Promise<void>;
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
  onSnapshot(cb: (rows: LocalAccessGrantRow[]) => void): () => void;
}