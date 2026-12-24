/** The waiting Threads the noticing state carries, by id and title. */

import type { ThreadsClient } from "../../../io/threads/threads-client";
import { isWaiting } from "../../../io/threads/threads-waiting";

export interface WaitingThread {
  id: string;
  title: string;
}

export function waitingThreads(threads: Pick<ThreadsClient, "threads"> | null): WaitingThread[] {
  if (threads === null) return [];
  return threads
    .threads()
    .filter(isWaiting)
    .map((thread) => ({ id: thread.id, title: thread.title }));
}
