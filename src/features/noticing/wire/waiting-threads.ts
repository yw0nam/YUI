/** The waiting Threads the noticing state carries, by id and title. */

import type { SignalGroup } from "../../../contract";
import { threadEventId } from "../../../io/threads/thread-event-id";
import type { ThreadsClient } from "../../../io/threads/threads-client";
import { isWaiting } from "../../../io/threads/threads-waiting";

export interface WaitingThread {
  id: string;
  title: string;
  /** Epoch ms of the Thread's last change. */
  updatedAt: number;
}

export function waitingThreads(
  threads: Pick<ThreadsClient, "threads"> | null,
  unsent: readonly SignalGroup[] = [],
): WaitingThread[] {
  if (threads === null) return [];
  const buffered = new Set(unsent.map((group) => group.envelope.event_id));
  return threads
    .threads()
    .filter((thread) => isWaiting(thread) && !buffered.has(threadEventId(thread.id)))
    .map((thread) => ({ id: thread.id, title: thread.title, updatedAt: thread.updated_at }));
}
