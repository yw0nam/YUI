/** Local folder access: the session rows, pending requests, outcomes, and operation results Rust returns. */

/** One active session folder access, as Settings › Permissions lists it. */
export interface FolderAccessRow {
  id: string;
  preset_id: string;
  name: string;
  display_path: string;
}

/** The active session folder access rows as the shell emits them, highest revision last. */
export interface LocalAccessSnapshot {
  revision: number;
  folders: FolderAccessRow[];
}

/** What an unapproved operation asks the user for: reading a folder. */
export type LocalAccessRequestKind = "folder_read";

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
