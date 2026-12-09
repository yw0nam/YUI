/** The OS screen lock as a boolean source: read once over the shell command, then kept over the two os_event names. */

import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
  type OsEventListen,
  type OsEventPayload,
  subscribeOsEvent,
} from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("screen-lock");

type Invoke = (command: string) => Promise<unknown>;

export interface ScreenLock {
  get(): boolean;
  subscribe(cb: (locked: boolean) => void): () => void;
  dispose(): void;
}

export function createScreenLock(
  deps: { listen?: OsEventListen; invoke?: Invoke } = {},
): ScreenLock {
  const invoke: Invoke = deps.invoke ?? tauriInvoke;
  // An injected pair is the seam itself; otherwise only the desktop runtime can answer.
  const live = (deps.invoke !== undefined && deps.listen !== undefined) || isTauri();
  let locked = false;
  const listeners = new Set<(locked: boolean) => void>();
  let heard = false;
  let unlisten: (() => void) | undefined;
  let disposed = false;

  const keep = (next: boolean): void => {
    if (next === locked) return;
    locked = next;
    log.info("lock_change", { locked });
    for (const cb of listeners) cb(locked);
  };

  const onTick = (payload: OsEventPayload): void => {
    if (payload.event_name !== "os_screen_lock" && payload.event_name !== "os_screen_unlock")
      return;
    heard = true;
    keep(payload.event_name === "os_screen_lock");
  };

  void subscribeOsEvent({ listen: deps.listen, onTick, log }).then(async (result) => {
    // A subscription resolving after dispose must not leak its unlisten.
    if (disposed) {
      result?.();
      return;
    }
    unlisten = result;
    if (!live) return;
    try {
      // A lock heard during the read is newer than the read's answer.
      const state = await invoke("screen_lock_state");
      if (typeof state === "boolean" && !heard && !disposed) keep(state);
    } catch (error) {
      log.warn("screen_lock_read_failed", { error: String(error) });
    }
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
