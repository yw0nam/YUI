/** Builds the state sent to the decision model: local time, windows, Threads, card, last lines and conversation. */

import type { ActivityEntry } from "../../../io/activity/activity-client";
import type { WindowNow } from "./moments";

export const CARD_CUT = 1000;
export const RECENT_WINDOW_MINUTES = 30;
export const MAX_RECENT_WINDOWS = 20;
export const MAX_SIMILAR_EARLIER = 5;
export const MAX_WAITING_THREADS = 10;
export const MAX_LAST_LINES = 5;
export const MAX_CONVERSATION = 10;

export interface SpokenLine {
  reason: string;
  line: string;
  at: number;
}

export interface DecisionStateInput {
  now: number;
  window: WindowNow;
  recent: readonly ActivityEntry[];
  similar: readonly ActivityEntry[];
  threadTitles: readonly string[];
  card: string;
  lastLines: readonly SpokenLine[];
  conversation?: readonly { role: "user" | "assistant"; text: string }[];
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Local calendar day as `YYYY-MM-DD`. */
export function localDay(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localStamp(ts: number): string {
  const date = new Date(ts);
  return `${localDay(ts)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const minutesAgo = (now: number, ts: number): number =>
  Math.max(0, Math.floor((now - ts) / 60_000));

const windowOf = (entry: ActivityEntry): WindowNow => ({
  app: entry.app ?? "",
  title: entry.title ?? "",
});

const windowsOf = (entries: readonly ActivityEntry[]): ActivityEntry[] =>
  entries.filter((entry) => entry.type === "app_change");

export function buildDecisionState(input: DecisionStateInput): Record<string, unknown> {
  const recent = windowsOf(input.recent).slice(-MAX_RECENT_WINDOWS);
  const similar = windowsOf(input.similar).slice(0, MAX_SIMILAR_EARLIER);
  return {
    local_time: localStamp(input.now),
    weekday: new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(new Date(input.now)),
    window_now: { app: input.window.app, title: input.window.title },
    recent_windows: recent.map((entry) => ({
      ...windowOf(entry),
      minutes_ago: minutesAgo(input.now, entry.ts),
    })),
    similar_earlier: similar.map((entry) => ({
      ...windowOf(entry),
      day: localDay(entry.ts),
    })),
    waiting_threads: input.threadTitles.slice(0, MAX_WAITING_THREADS),
    card: Array.from(input.card).slice(0, CARD_CUT).join(""),
    recent_lines: input.lastLines.slice(-MAX_LAST_LINES).map((line) => ({
      reason: line.reason,
      line: line.line,
      minutes_ago: minutesAgo(input.now, line.at),
    })),
    ...(input.conversation !== undefined
      ? {
          conversation: input.conversation.slice(-MAX_CONVERSATION).map(({ role, text }) => ({
            role,
            text,
          })),
        }
      : {}),
  };
}
