/** Local files and commands: the session folder and command rows, pending requests, outcomes, and operation results Rust returns. */

/** One active session access to a folder or a single file, as Settings › Permissions lists it. */
export interface FolderAccessRow {
  id: string;
  preset_id: string;
  name: string;
  display_path: string;
  kind: "folder" | "file";
  /** `read` was answered in the Ask window; `read_dropped` came from a drop the user sent. */
  access: "read" | "read_dropped" | "read_write";
}

/** One file or folder dropped onto a character window, held in Rust behind its token until sent. */
export interface DroppedItem {
  token: string;
  name: string;
  kind: "folder" | "file";
  display_path: string;
}

/** A dropped file or folder a sent turn made readable, as `files attached:` lists it. */
export interface AttachedFile {
  kind: "folder" | "file";
  path: string;
}

/** What activating dropped tokens on send returns: the attached files, or the tokens Rust no longer holds. */
export type ActivateDroppedResult =
  | { outcome: "attached"; files: AttachedFile[] }
  | { outcome: "unknown"; tokens: string[] };

/** One Command allowance: this preset runs this exact command in this folder without the Ask. */
export interface CommandAccessRow {
  id: string;
  preset_id: string;
  command: string;
  display_cwd: string;
}

/** One Allow all commands row: this preset runs any yui_exec command without the Ask until YUI quits. */
export interface AllCommandsRow {
  id: string;
  preset_id: string;
}

/** Whether Allow all commands is on for the caller's preset at this snapshot revision. */
export interface AllCommandsState {
  revision: number;
  on: boolean;
}

/** The active session folder access rows, Command allowances and All commands rows as the shell emits them, highest revision last. */
export interface LocalAccessSnapshot {
  revision: number;
  folders: FolderAccessRow[];
  commands: CommandAccessRow[];
  all_commands: AllCommandsRow[];
}

/** What an unapproved operation asks the user for: reading a folder, editing in it, or running a command. */
export type LocalAccessRequestKind = "folder_read" | "folder_write" | "exec";

/** The user's answer to an access request; `once` and `allow_all` apply to a command request only. */
export type LocalAccessDecision = "deny" | "once" | "allow" | "allow_all";

/** A pending folder access request recorded by Rust until answered, cancelled, or expired. */
export interface LocalAccessRequest {
  id: string;
  preset_id: string;
  kind: LocalAccessRequestKind;
  folder_path: string;
  target_path: string;
  /** The exact command line; set only for an `exec` request, whose `folder_path` is the canonical cwd. */
  command?: string;
  why?: string;
  /** Epoch ms when Rust expires the request. */
  deadline: number;
}

/** How a pending folder access request ended in Rust. */
export type LocalAccessOutcome =
  | { outcome: "allowed" }
  | { outcome: "allowed_once" }
  | { outcome: "denied"; note?: string }
  | { outcome: "expired" }
  | { outcome: "stopped" };

/** A folder access request as the Ask window draws it; Rust owns the request and its answer. */
export interface LocalAccessRequestFrame {
  type: "local_access_request";
  request_id: string;
  /** The character's name, as the card's title shows it. */
  name: string;
  kind: LocalAccessRequestKind;
  folder_path: string;
  target_path: string;
  /** The exact command line of an `exec` request. */
  command?: string;
  why?: string;
  /** Epoch ms from Rust's deadline; omitted while in the expired phase. */
  expires_at?: number;
  /** Set after Rust expires the request, while the card lingers briefly. */
  phase?: "expired";
}

/** What a local file operation returns: its output, the request it recorded, OS refusal, or an error. */
export type LocalOpResponse =
  | { status: "ok"; text: string; images?: string[] }
  | { status: "needs_access"; request: LocalAccessRequest }
  | { status: "os_permission_denied"; path: string }
  | { status: "error"; message: string };
