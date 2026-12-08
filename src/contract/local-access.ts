/** Local folder access: the session rows, pending requests, outcomes, and operation results Rust returns. */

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

/** The active session folder access rows as the shell emits them, highest revision last. */
export interface LocalAccessSnapshot {
  revision: number;
  folders: FolderAccessRow[];
}

/** What an unapproved operation asks the user for: reading a folder. */
export type LocalAccessRequestKind = "folder_read" | "folder_write";

/** A pending folder access request recorded by Rust until answered, cancelled, or expired. */
export interface LocalAccessRequest {
  id: string;
  preset_id: string;
  kind: LocalAccessRequestKind;
  folder_path: string;
  target_path: string;
  why?: string;
  /** Epoch ms when Rust expires the request. */
  deadline: number;
}

/** How a pending folder access request ended in Rust. */
export type LocalAccessOutcome =
  | { outcome: "allowed" }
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
