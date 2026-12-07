/** Local files and commands: the session grants and operation results the Rust shell returns. */

/** What a session grant allows: dropped files read, a folder read, a folder read and write, or commands. */
export type LocalAccessScope = "read_dropped" | "read" | "read_write" | "exec";

/** One active session grant, as Settings › Permissions lists it. */
export interface LocalAccessGrantRow {
  id: string;
  preset_id: string;
  name: string;
  display_path: string;
  scope: LocalAccessScope;
}

/** One file or folder the OS dropped on a character window, as the pills name it. */
export interface DroppedInspectItem {
  id: string;
  name: string;
  kind: "file" | "folder";
  display_path: string;
}

/** One file or folder the user attached to this turn's message. */
export interface AttachedFileContext {
  kind: "file" | "folder";
  path: string;
}

/** The active session grants as the shell emits them, highest revision last. */
export interface LocalAccessSnapshot {
  revision: number;
  grants: LocalAccessGrantRow[];
}

/** What an ungranted operation asks the user for: a folder read, a folder write, or commands. */
export type LocalAccessRequestKind = "folder_read" | "folder_write" | "exec";

/** A Local access request as the Ask window draws it: the client raises it, so it never crosses the push transport. */
export interface LocalAccessRequestFrame {
  type: "local_access_request";
  request_id: string;
  /** The character's name, as the card's title shows it. */
  name: string;
  kind: LocalAccessRequestKind;
  folder_path: string;
  /** Exec only: the command the user is asked to allow. */
  command?: string;
  why?: string;
  /** Epoch ms; set when the frame heads the queue. */
  expires_at?: number;
}

/** The user's pick on one Local access request. */
export interface LocalAccessRequestDecision {
  type: "local_access_request";
  request_id: string;
  allow: boolean;
  note?: string;
}

/** Allowed or denied, or unanswered when the card expired or the turn stopped. */
export type LocalAccessRequestResult = { allow: boolean; note?: string } | "no answer";

/** Asks the user once; the signal withdraws the ask. */
export type RequestLocalAccess = (
  request: {
    kind: LocalAccessRequestKind;
    folder_path: string;
    /** Exec only: the command the user is asked to allow. */
    command?: string;
    why?: string;
  },
  signal?: AbortSignal,
) => Promise<LocalAccessRequestResult>;

/** What a local operation returns: its output, the grant it needs, the OS blocking it, or another failure. */
export type LocalOpResponse =
  | { status: "ok"; text: string; images?: string[] }
  | {
      status: "needs_grant";
      kind: LocalAccessRequestKind;
      folder_path: string;
      display_path: string;
      request_token: string;
    }
  | { status: "os_permission_denied"; path: string; message: string }
  | { status: "error"; message: string };
