/** The activity record's commands as the webview calls them: its status, and deleting from a time on. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../logger";
import { isTauri } from "../../tauri-env";

const log = createLogger("activity-client");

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
  /** Answers off with readable titles outside the desktop app and when the shell cannot tell. */
  status(): Promise<ActivityStatus>;
  /** Deletes every entry at or after `ms` (epoch milliseconds); rejects when not everything was deleted. */
  deleteSince(ms: number): Promise<void>;
}

const OFF: ActivityStatus = {
  on: false,
  paused: false,
  opened_new: false,
  titles_readable: true,
};

export function createActivityClient(
  deps: { isTauri: () => boolean; invoke: typeof invoke } = { isTauri, invoke },
): ActivityClient {
  return {
    async status() {
      if (!deps.isTauri()) return OFF;
      try {
        return await deps.invoke<ActivityStatus>("activity_status");
      } catch (err) {
        log.warn("status_failed", { error: String(err) });
        return OFF;
      }
    },
    async deleteSince(ms) {
      if (!deps.isTauri()) return;
      await deps.invoke("activity_delete_since", { ms });
    },
  };
}
