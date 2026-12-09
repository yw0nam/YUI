/** The OS screen lock as a boolean source over the two os_event names, false at start. */

import {
  type OsEventListen,
  type OsEventPayload,
  subscribeOsEvent,
} from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";

const log = createLogger("screen-lock");

export interface ScreenLock {
  get(): boolean;
  subscribe(cb: (locked: boolean) => void): () => void;
  dispose(): void;
}

export function createScreenLock(deps: { listen?: OsEventListen } = {}): ScreenLock {
  let locked = false;
  const listeners = new Set<(locked: boolean) => void>();
  let unlisten: (() => void) | undefined;
  let disposed = false;

  const onTick = (payload: OsEventPayload): void => {
    if (payload.event_name !== "os_screen_lock" && payload.event_name !== "os_screen_unlock")
      return;
    const next = payload.event_name === "os_screen_lock";
    if (next === locked) return;
    locked = next;
    log.info("lock_change", { locked });
    for (const cb of listeners) cb(locked);
  };

  void subscribeOsEvent({ listen: deps.listen, onTick, log }).then((result) => {
    // A subscription resolving after dispose must not leak its unlisten.
    if (disposed) result?.();
    else unlisten = result;
  });

  return {
    get: () => locked,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {
      disposed = true;
      unlisten?.();
      unlisten = undefined;
      listeners.clear();
    },
  };
}
