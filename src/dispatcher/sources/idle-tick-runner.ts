/**
 * idle-tick-runner — the `os_idle_tick` subscription the proactive sources share.
 *
 * Owns the subscribe/unsubscribe lifecycle (concurrent `start()` calls coalesce, a `stop()` during a
 * pending `start()` releases the late subscription) and decodes each tick into its idle time and
 * presence before the source's rule runs.
 */

import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import { subscribeOsEvent } from "../../io/window/tauri-listen";

export interface IdleTick {
  idleMs: number;
  /** True when `idleMs` is within `presentMaxIdleMs`; always false when no threshold is given. */
  present: boolean;
  payload: OsEventPayload;
}

export interface IdleTickRunnerDeps {
  listen?: OsEventListen;
  log: { debug: (msg: string, meta?: Record<string, unknown>) => void };
  presentMaxIdleMs?: () => number;
  /** Runs at the start of each `start()` that subscribes, before the subscription. */
  onStart?: () => void;
  onTick: (tick: IdleTick) => void;
}

export interface IdleTickRunner {
  start(): Promise<void>;
  stop(): void;
}

export function createIdleTickRunner(deps: IdleTickRunnerDeps): IdleTickRunner {
  let unlisten: (() => void) | undefined;
  let starting: Promise<void> | undefined;
  // Bumped by every start and stop, so a subscription that resolves late can tell it was cancelled.
  let generation = 0;

  function safeUnlisten(fn: () => void | Promise<void>): void {
    const report = (err: unknown) =>
      deps.log.debug("unlisten_failed", { degrade: true, error: String(err) });
    try {
      // Tauri's unlisten returns a promise that can reject; stop() stays synchronous.
      void Promise.resolve(fn()).catch(report);
    } catch (err) {
      report(err);
    }
  }

  async function subscribe(myGen: number): Promise<void> {
    deps.onStart?.();
    if (generation !== myGen) return;
    const fn = await subscribeOsEvent({
      listen: deps.listen,
      log: deps.log,
      onTick: (payload) => {
        if (generation !== myGen) return;
        if (payload.event_name !== "os_idle_tick") return;
        const idleMs = payload.data.os_idle_ms;
        // Null idle (e.g. Windows) carries no presence signal.
        if (idleMs == null) return;
        const present = deps.presentMaxIdleMs !== undefined && idleMs <= deps.presentMaxIdleMs();
        deps.onTick({ idleMs, present, payload });
      },
    });
    if (!fn) return;
    if (generation !== myGen) safeUnlisten(fn);
    else unlisten = fn;
  }

  function start(): Promise<void> {
    if (unlisten) return Promise.resolve();
    // Published before onStart and the subscription run, so a re-entrant start() coalesces too.
    if (starting) return starting;
    const myGen = ++generation;
    let resolve!: () => void;
    let reject!: (err: unknown) => void;
    const pending = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    starting = pending;
    subscribe(myGen).then(
      () => {
        if (starting === pending) starting = undefined;
        resolve();
      },
      (err) => {
        if (starting === pending) starting = undefined;
        reject(err);
      },
    );
    return pending;
  }

  function stop(): void {
    generation++;
    starting = undefined;
    const fn = unlisten;
    unlisten = undefined;
    if (fn) safeUnlisten(fn);
  }

  return { start, stop };
}
