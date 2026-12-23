/** yui.activity: searches the activity record as text rows while noticing is on. */

import type { NoticingSettings } from "../../../../settings/noticing/noticing-settings";
import type { ActivityEntry } from "../../../activity/activity-client";
import { oneLine } from "../../one-line";
import type { YuiMethod, YuiNamespace } from "./namespace";

const SEARCH_LIMIT = 20;

const ACTIVITY_DECLARATION = `  activity: {
    /** The recorded windows whose app or title holds query, newest first, at most 20 rows: local date and time, app, title. */
    search(query: string): Promise<string>;
  };`;

/** The shell search and the noticing switch yui.activity depends on. */
export interface ActivityPort {
  /** Searches the record; rejects when the shell cannot read it. */
  search(query: string, limit: number): Promise<ActivityEntry[]>;
  /** The noticing setting; only `enabled` gates the namespace, so pause keeps search. */
  noticing(): Pick<NoticingSettings, "enabled" | "paused">;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Local wall-clock `YYYY-MM-DD HH:MM`. */
function localTime(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function rowOf(entry: ActivityEntry): string {
  return [localTime(entry.ts), oneLine(entry.app ?? "-"), oneLine(entry.title ?? "-")].join(" | ");
}

/** The yui.activity.search result: rows newest first, then the count cut away. */
function searchText(entries: readonly ActivityEntry[], query: string): string {
  const shown = entries.slice(0, SEARCH_LIMIT);
  if (shown.length === 0) return `no activity matches "${query}"`;
  return shown.map(rowOf).join("\n");
}

export function createActivityApi(deps: ActivityPort): YuiNamespace {
  const search: YuiMethod = async (_signal, query) => {
    if (typeof query !== "string" || query.trim() === "")
      throw new TypeError("yui.activity.search: query must be a non-empty string");
    if (!deps.noticing().enabled) return "error: the activity record is off";
    const trimmed = query.trim();
    try {
      return searchText(await deps.search(trimmed, SEARCH_LIMIT), trimmed);
    } catch (err) {
      return `error: ${err instanceof Error ? err.message : String(err)}`;
    }
  };

  return {
    methods: { search },
    declaration: ACTIVITY_DECLARATION,
    present: () => deps.noticing().enabled,
  };
}
