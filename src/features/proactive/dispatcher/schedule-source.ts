/**
 * schedule_source — clock-time schedule firing source.
 *
 * Subscribes to the shared `os_event` channel, reads bare `os_idle_tick`, and
 * fires `schedule.<cue_id>` (tier2) within two hours after `cue.time`, clamped to local midnight,
 * at most one cue per tick.
 * A cue pushes once per local day per run; it is persisted as fired only once its turn ends ok
 * (`markSpoken`), so a restart inside its grace window brings back a cue that was never spoken.
 * `isEnabled()` and per-cue `enabled` gate firing only — toggling does not stop the subscription.
 *
 * firing ≠ judgment: this only produces a candidate event; the backend decides
 * whether/what to speak.
 */

import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import type { ScheduledCue } from "../../../settings/cues/schedule-settings";
import type { PersistedStorage } from "../../../settings/persisted-store";
import { createFiredDayStore, dayKeyOf } from "./fired-day-store";
import { createIdleTickRunner } from "../../../dispatcher/sources/idle-tick-runner";

const log = createLogger("schedule-source");

export const GRACE_MINUTES = 120;

/** Epoch ms the cue came due: its time on the tick's local day. */
function dueAtOf(ts: number, hour: number, minute: number): number {
  const due = new Date(ts);
  due.setHours(hour, minute, 0, 0);
  return due.getTime();
}

/** Epoch ms the cue's wait ends: its time plus the grace window, clamped to the end of `ts`'s local day. */
function expiresAtOf(ts: number, hour: number, minute: number): number {
  const due = new Date(ts);
  due.setHours(hour, minute + GRACE_MINUTES, 0, 0);
  const end = new Date(ts);
  end.setHours(24, 0, 0, 0);
  return Math.min(due.getTime(), end.getTime());
}

interface ScheduleSourceDeps {
  bus: Pick<EventBus, "push">;
  getCues: () => ScheduledCue[];
  /** Read inside the tick handler — gates firing without stopping the source. */
  isEnabled: () => boolean;
  /** Injectable channel listen; defaults to the resolved Tauri `listen`. */
  listen?: OsEventListen;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
  /** Injectable fired-day persistence; defaults to the `yui.schedule-fired` store. */
  firedStorage?: PersistedStorage<Record<string, string>>;
}

export interface ScheduleSource {
  start(): Promise<void>;
  stop(): void;
  /** A turn ended ok: persists the day mark of each of this source's cues it carried, itself or in `payload.waited`. */
  markSpoken(env: BusEnvelope): void;
}

export function createScheduleSource(deps: ScheduleSourceDeps): ScheduleSource {
  const { bus, getCues, isEnabled } = deps;
  const now = deps.now ?? Date.now;
  const fired = createFiredDayStore("yui.schedule-fired", deps.firedStorage);

  // Cues pushed this run, as `<cue id>@<day>`: a pushed cue waits in the dispatcher, so it pushes once.
  const pushed = new Set<string>();

  function markSpoken(env: BusEnvelope): void {
    const waited = Array.isArray(env.payload?.waited) ? (env.payload.waited as BusEnvelope[]) : [];
    let marked = false;
    for (const e of [env, ...waited]) {
      const cueId = e.payload?.cue_id;
      if (!e.event_name.startsWith("schedule.") || typeof cueId !== "string") continue;
      fired.mark(cueId, dayKeyOf(e.ts));
      marked = true;
    }
    if (marked) fired.save(dayKeyOf(now()));
  }

  function onTick(): void {
    const ts = now();
    const d = new Date(ts);
    const dayKey = dayKeyOf(ts);
    const currentHHMM = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const nowMinutes = d.getHours() * 60 + d.getMinutes();

    if (!isEnabled()) return;

    for (const cue of getCues()) {
      const [cueHour, cueMinute] = cue.time.split(":").map(Number);
      const cueMinutes = cueHour * 60 + cueMinute;
      if (!Number.isFinite(cueMinutes)) continue;
      const delta = nowMinutes - cueMinutes;
      const key = `${cue.id}@${dayKey}`;
      if (!cue.enabled || fired.isFired(cue.id, dayKey) || pushed.has(key)) continue;
      // Late-evening cues clamp at local midnight (see expiresAtOf).
      if (delta < 0 || delta > GRACE_MINUTES) continue;
      const env: BusEnvelope = {
        source: "timer_scheduler",
        event_name: `schedule.${cue.id}`,
        ts,
        payload: {
          cue_id: cue.id,
          label: cue.label,
          context: cue.context,
          time: cue.time,
          due_at: dueAtOf(ts, cueHour, cueMinute),
          expires_at: expiresAtOf(ts, cueHour, cueMinute),
        },
      };
      bus.push(env);
      log.info("fire", { cue_id: cue.id, local_time: currentHHMM });
      pushed.add(key);
      // One cue per tick; the next due cue pushes on the next tick and waits beside it.
      break;
    }
  }

  // No presence threshold: a due cue is offered while the user is away too.
  const runner = createIdleTickRunner({ listen: deps.listen, log, onTick });

  return { start: runner.start, stop: runner.stop, markSpoken };
}
