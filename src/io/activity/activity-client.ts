/** The activity record's commands and delete event for the webview: status, configure, recent, similar, facts and deleting from a time on. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../logger";
import { isTauri } from "../../tauri-env";

const log = createLogger("activity-client");

type ActivityListen = (
  event: string,
  handler: (e: { payload: unknown }) => void,
) => Promise<() => void>;

async function defaultListen(
  event: string,
  handler: (e: { payload: unknown }) => void,
): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen(event, handler);
}

/** The record's state as the shell reports it. */
export interface ActivityStatus {
  on: boolean;
  /** Turned on, and the record could not open, as when its key cannot be saved. */
  failed: boolean;
  paused: boolean;
  /** A new record was started because the earlier one's key could not be read. */
  opened_new: boolean;
  /** False on macOS without the Screen Recording permission: entries carry the app alone. */
  titles_readable: boolean;
}

/** What the record computes for the front window. */
export interface ActivityFacts {
  worked_minutes: number;
  days_seen: number;
}

export interface ActivityClient {
  /** Answers off with readable titles outside the desktop app and when the shell cannot tell. */
  status(): Promise<ActivityStatus>;
  /** Sets the record's switch, pause and excluded apps; main's window only. */
  configure(input: {
    enabled: boolean;
    paused: boolean;
    excluded: readonly string[];
  }): Promise<ActivityStatus>;
  /** Entries of the last `minutes` minutes, newest last. */
  recent(minutes: number): Promise<ActivityEntry[]>;
  /** Up to five earlier-day entries similar to `title`. */
  similar(title: string): Promise<ActivityEntry[]>;
  /** Worked minutes since the last break and local days the app and title were seen. */
  facts(app: string, title: string): Promise<ActivityFacts>;
  /** Up to `limit` entries whose app or title holds `query`, newest first; rejects when not readable. */
  search(query: string, limit: number): Promise<ActivityEntry[]>;
  /** Deletes every entry at or after `ms` (epoch milliseconds); rejects when not everything was deleted. */
  deleteSince(ms: number): Promise<void>;
  /** Deletes every entry in memory and on disk; rejects when not everything was deleted. */
  deleteAll(): Promise<void>;
  /** Calls `listener` after each delete, a partial one included; returns an unsubscribe. */
  onDeleted(listener: () => void): () => void;
  /** Calls `listener` with the status once it listens, then each time the shell tells it anew; returns an unsubscribe. */
  onStatus(listener: (status: ActivityStatus) => void): () => void;
}

/** One recorded transition; `gap` time has no app or title. */
export interface ActivityEntry {
  ts: number;
  type: "app_change" | "idle_start" | "idle_end" | "gap";
  app: string | null;
  title: string | null;
}

const OFF: ActivityStatus = {
  on: false,
  failed: false,
  paused: false,
  opened_new: false,
  titles_readable: true,
};

const NO_FACTS: ActivityFacts = { worked_minutes: 0, days_seen: 0 };

export function createActivityClient(
  deps: { isTauri: () => boolean; invoke: typeof invoke; listen?: ActivityListen } = {
    isTauri,
    invoke,
  },
): ActivityClient {
  const listen = deps.listen ?? defaultListen;

  /** Listens until the returned call; `ready` runs once the shell's event is heard. */
  function subscribe<T>(
    event: string,
    handler: (payload: T) => void,
    ready?: (live: () => boolean) => Promise<void>,
  ): () => void {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void listen(event, (e) => {
      if (!disposed) handler(e.payload as T);
    })
      .then((fn) => {
        if (disposed) {
          fn();
          return;
        }
        unlisten = fn;
        return ready?.(() => !disposed);
      })
      .catch((err) => log.warn("listen_failed", { event, error: String(err) }));
    return () => {
      disposed = true;
      unlisten?.();
      unlisten = undefined;
    };
  }

  const client: ActivityClient = {
    async status() {
      if (!deps.isTauri()) return OFF;
      try {
        return await deps.invoke<ActivityStatus>("activity_status");
      } catch (err) {
        log.warn("status_failed", { error: String(err) });
        return OFF;
      }
    },
    async configure(input) {
      if (!deps.isTauri()) return OFF;
      try {
        return await deps.invoke<ActivityStatus>("activity_configure", input);
      } catch (err) {
        log.warn("configure_failed", { error: String(err) });
        return OFF;
      }
    },
    async recent(minutes) {
      if (!deps.isTauri()) return [];
      try {
        return await deps.invoke<ActivityEntry[]>("activity_recent", { minutes });
      } catch (err) {
        log.warn("recent_failed", { error: String(err) });
        return [];
      }
    },
    async similar(title) {
      if (!deps.isTauri()) return [];
      try {
        return await deps.invoke<ActivityEntry[]>("activity_similar", { title });
      } catch (err) {
        log.warn("similar_failed", { error: String(err) });
        return [];
      }
    },
    async facts(app, title) {
      if (!deps.isTauri()) return NO_FACTS;
      try {
        return await deps.invoke<ActivityFacts>("activity_facts", { app, title });
      } catch (err) {
        log.warn("facts_failed", { error: String(err) });
        return NO_FACTS;
      }
    },
    async search(query, limit) {
      if (!deps.isTauri()) throw new Error("activity search needs the desktop app");
      return deps.invoke<ActivityEntry[]>("activity_search", { query, limit });
    },
    async deleteSince(ms) {
      if (!deps.isTauri()) return;
      await deps.invoke("activity_delete_since", { ms });
    },
    async deleteAll() {
      if (!deps.isTauri()) return;
      await deps.invoke("activity_delete_since", { ms: 0 });
    },
    onStatus(listener) {
      if (!deps.isTauri()) return () => {};
      let heard = false;
      return subscribe<ActivityStatus>(
        "activity-status",
        (status) => {
          heard = true;
          listener(status);
        },
        // A configure may have ended before this listened; one that ended since is newer than this answer.
        async (live) => {
          const status = await client.status();
          if (live() && !heard) listener(status);
        },
      );
    },
    onDeleted(listener) {
      if (!deps.isTauri()) return () => {};
      return subscribe("activity-deleted", () => listener());
    },
  };
  return client;
}
