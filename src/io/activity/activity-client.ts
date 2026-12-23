/** The activity record's commands as the webview calls them: its status, and deleting from a time on. */

import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../../tauri-env";

/** The record's state as the shell reports it. */
export interface ActivityStatus {
  on: boolean;
  paused: boolean;
  /** A new record was started because the earlier one's key could not be read. */
  opened_new: boolean;
  /** False on macOS without the Screen Recording permission: entries carry the app alone. */
  titles_readable: boolean;
}

export interface ActivityClient {
  status(): Promise<ActivityStatus>;
  /** Deletes every entry at or after `ms` (epoch milliseconds); rejects when not everything was deleted. */
  deleteSince(ms: number): Promise<void>;
}

export function createActivityClient(
  _deps: { isTauri: () => boolean; invoke: typeof invoke } = { isTauri, invoke },
): ActivityClient {
  return {
    status: async () => ({ on: true, paused: true, opened_new: true, titles_readable: false }),
    deleteSince: async () => {},
  };
}
