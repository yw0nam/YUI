/** The titles of the waiting Threads the noticing state carries. */

import type { ThreadsClient } from "../../../io/threads/threads-client";
import { isWaiting } from "../../../io/threads/threads-waiting";

export function waitingThreadTitles(threads: Pick<ThreadsClient, "threads"> | null): string[] {
  if (threads === null) return [];
  return threads
    .threads()
    .filter(isWaiting)
    .map((thread) => thread.title);
}
