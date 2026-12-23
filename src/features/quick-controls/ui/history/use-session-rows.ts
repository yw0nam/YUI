/** The transcript as sessions, newest first, each with its rows: its messages and the signals of its turns. */

import { useMemo, useSyncExternalStore } from "react";
import {
  type ChatSession,
  projectSessions,
} from "../../../../io/chat/conversation/chat-history-store";
import type { HistoryPorts } from "./history-ports";
import { type HistoryRow, mergeSessionRows } from "./history-rows";

export interface SessionRows {
  sessions: ChatSession[];
  /** One list per session, in the same order. */
  rows: HistoryRow[][];
}

export function useSessionRows(ports: Pick<HistoryPorts, "transcript" | "signals">): SessionRows {
  const items = useSyncExternalStore(ports.transcript.subscribe, ports.transcript.current);
  const records = useSyncExternalStore(ports.signals.subscribe, ports.signals.current);
  const sessions = useMemo(() => projectSessions(items), [items]);
  const rows = useMemo(() => mergeSessionRows(sessions, records), [sessions, records]);
  return { sessions, rows };
}
