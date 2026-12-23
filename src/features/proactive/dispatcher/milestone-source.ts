/**
 * milestone_source — once-per-day client clock facts.
 *
 * Subscribes to the shared `os_event` channel, reads bare `os_idle_tick`, and fires
 * `time_milestone.first_activity` (tier2) on the first tick of the local day that finds
 * the user "present" (OS idle within `present_max_idle_ms`). Every present tick records
 * the user's presence into `yui.last-together` through the store's once-a-minute
 * `record`; the day's first present tick snapshots the store, and the fired payload
 * carries that snapshot as `last_together` until the fire marks the day fired. The day key is
 * persisted across restarts; `isEnabled()` gates firing only, without stopping the
 * subscription. Buffered `/signals` groups ride the same candidate event.
 *
 * firing ≠ judgment: this only produces a candidate event; the backend decides
 * whether/what to speak.
 */

import type { SignalGroup } from "../../../contract";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import type { PersistedStorage } from "../../../settings/persisted-store";
import type { LastTogetherStore } from "../../../settings/presence/last-together-settings";
import { createFiredDayStore, dayKeyOf } from "./fired-day-store";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";

const log = createLogger("milestone-source");

const MILESTONE_NAME = "first_activity" as const;

interface MilestoneSourceDeps {
  bus: Pick<EventBus, "push">;
  present_max_idle_ms: number;
  /** Read inside the tick handler — gates firing without stopping the source. */
  isEnabled: () => boolean;
  /** Takes every buffered `/signals` group and empties the buffers. */
  drainSignals: () => SignalGroup[];
  /** Injectable channel listen; defaults to the resolved Tauri `listen`. */
  listen?: OsEventListen;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
  /** Injectable fired-day persistence; defaults to the `yui.milestone-fired` store. */
  firedStorage?: PersistedStorage<Record<string, string>>;
  /** The window's last-presence store: read for the payload, written on present ticks. */
  lastTogether: Pick<LastTogetherStore, "get" | "record">;
}

export interface FirstActivity {
  name: typeof MILESTONE_NAME;
  local_time: string;
}

export interface MilestoneSource {
  start(): Promise<void>;
  stop(): void;
}

export function createMilestoneSource(deps: MilestoneSourceDeps): MilestoneSource {
  const { bus, present_max_idle_ms, isEnabled, drainSignals } = deps;
  const now = deps.now ?? Date.now;
  const fired = createFiredDayStore("yui.milestone-fired", deps.firedStorage);
  const lastTogether = deps.lastTogether;

  // The day's first present tick snapshots the store; the fire carries the snapshot until the day is marked.
  let snapshotDay: string | null = null;
  let snapshotAt: number | null = null;

  /** The day's first activity at `ts` while it is enabled and not yet marked today. */
  function owed(ts: number, dayKey: string): FirstActivity | null {
    if (!isEnabled()) return null;
    if (fired.isFired(MILESTONE_NAME, dayKey)) return null;
    const d = new Date(ts);
    const localTime = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return { name: MILESTONE_NAME, local_time: localTime };
  }

  function onTick({ present }: IdleTick): void {
    if (!present) return;

    const ts = now();
    const dayKey = dayKeyOf(ts);
    if (snapshotDay !== dayKey) {
      snapshotAt = lastTogether.get().at;
      snapshotDay = dayKey;
    }
    lastTogether.record(ts);
    const first = owed(ts, dayKey);
    if (!first) return;
    let signals: SignalGroup[] = [];
    try {
      signals = drainSignals();
    } catch (error) {
      log.warn("signal_drain_failed", error);
    }
    // A dropped candidate's groups come back through the dispatcher's onTurnDropped or the bus's onDrop.
    const env: BusEnvelope = {
      source: "os_event_watcher",
      event_name: `time_milestone.${MILESTONE_NAME}`,
      ts,
      payload: {
        ...first,
        last_together: snapshotAt,
        ...(signals.length > 0 ? { signals } : {}),
      },
    };
    if (!bus.push(env)) {
      log.warn("push_rejected", { name: MILESTONE_NAME });
      return;
    }
    log.info("fire", first);
    fired.mark(MILESTONE_NAME, dayKey);
    fired.save();
  }

  const runner = createIdleTickRunner({
    listen: deps.listen,
    log,
    presentMaxIdleMs: present_max_idle_ms,
    onTick,
  });

  return { start: runner.start, stop: runner.stop };
}
