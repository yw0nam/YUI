/** Routes the pet window's Allow all commands snapshot feed and Turn off command to the status label. */

import type { AllCommandsState } from "../../../contract";
import type { SnapshotFeed } from "../../../io/snapshot-feed/snapshot-feed";
import type { AllCommandsCue } from "../../../ui/chips/all-commands-cue";
import type { PetLocalAccessClient } from "../io/local-access-client";

export interface AllCommandsWire extends AllCommandsCue {
  /** Starts the snapshot feed after the window's preset binding is ready. */
  start(client: Pick<PetLocalAccessClient, "allCommandsFeed" | "turnOffAllCommands">): void;
  dispose(): void;
}

export function createAllCommandsWire(presetId: string): AllCommandsWire {
  let active = false;
  let disposed = false;
  let feed: SnapshotFeed<AllCommandsState> | null = null;
  let unsubscribeFeed: (() => void) | null = null;
  let clientRef: Pick<PetLocalAccessClient, "turnOffAllCommands"> | null = null;
  const listeners = new Set<() => void>();

  function update(next: boolean): void {
    if (next === active) return;
    active = next;
    for (const listener of listeners) listener();
  }

  function stopFeed(): void {
    unsubscribeFeed?.();
    unsubscribeFeed = null;
    feed?.dispose();
    feed = null;
  }

  return {
    on: () => active,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    turnOff: () => (clientRef ? clientRef.turnOffAllCommands() : Promise.resolve()),
    start(client) {
      if (disposed) return;
      stopFeed();
      clientRef = client;
      feed = client.allCommandsFeed(presetId);
      unsubscribeFeed = feed.subscribe((state) => update(state.on));
      const initial = feed.snapshot();
      if (initial !== null) update(initial.on);
    },
    dispose() {
      disposed = true;
      stopFeed();
      clientRef = null;
      listeners.clear();
    },
  };
}
