/**
 * proactive_source — idle-gap proactive firing source.
 *
 * Subscribes to the shared `os_event` channel, reads bare `os_idle_tick`, and
 * fires `proactive.<cue_id>` (tier2) when the user is "present" (OS idle within
 * `present_max_idle_ms`) and a cue's gap has reached `cue.idle_min` minutes.
 * Each cue then re-fires on that same `cue.idle_min` period for as long as the
 * user stays present. When several cues come due in one tick they share a single
 * tick timestamp and push longest-`idle_min` first. `noteInteraction` re-anchors
 * the gap and clears the per-cue schedules. `isEnabled()` and per-cue `enabled`
 * gate firing only — toggling does not stop the subscription. Presence alone does
 * NOT reset the gap.
 *
 * firing ≠ judgment: this only produces a candidate event; the backend decides
 * whether/what to speak.
 */

import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";
import type { ProactiveCue } from "../../../settings/cues/proactive-settings";

const log = createLogger("proactive-source");

interface ProactiveSourceDeps {
  bus: Pick<EventBus, "push">;
  present_max_idle_ms: number;
  getCues: () => ProactiveCue[];
  /** Read inside the tick handler — gates firing without stopping the source. */
  isEnabled: () => boolean;
  /** While the decision model decides this family now, each due cue is handed to it instead of the bus. */
  isNoticingActive?: () => boolean;
  onDueCue?: (cue: DueCue) => void;
  /** Injectable channel listen; defaults to the resolved Tauri `listen`. */
  listen?: OsEventListen;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
}

/** A due idle cue as handed to the decision model. */
export interface DueCue {
  id: string;
  label: string;
  context: string;
  gap_ms: number;
}

export interface ProactiveSource {
  start(): Promise<void>;
  stop(): void;
  /** Re-anchor the idle gap and clear per-cue latches (user activity edge). */
  noteInteraction(ts?: number): void;
}

export function createProactiveSource(deps: ProactiveSourceDeps): ProactiveSource {
  const { bus, present_max_idle_ms, getCues, isEnabled } = deps;
  const now = deps.now ?? Date.now;

  let lastInteractionTs = 0;
  const lastFired = new Map<string, number>();

  function noteInteraction(ts?: number): void {
    lastInteractionTs = ts ?? now();
    lastFired.clear();
  }

  function onTick({ present }: IdleTick): void {
    if (!present) return;
    if (!isEnabled()) return;

    const tickNow = now();
    const gap = tickNow - lastInteractionTs;
    // Longest idle_min first so the longer-term cue wins same-tick push order.
    const cues = [...getCues()].sort((a, b) => b.idle_min - a.idle_min);
    for (const cue of cues) {
      if (!cue.enabled) continue;
      const anchor = lastFired.get(cue.id) ?? lastInteractionTs;
      if (tickNow - anchor < cue.idle_min * 60_000) continue;
      lastFired.set(cue.id, tickNow);
      if (deps.isNoticingActive?.() === true) {
        deps.onDueCue?.({ id: cue.id, label: cue.label, context: cue.context, gap_ms: gap });
        continue;
      }
      const env: BusEnvelope = {
        source: "timer_scheduler",
        event_name: `proactive.${cue.id}`,
        ts: tickNow,
        payload: {
          cue_id: cue.id,
          label: cue.label,
          context: cue.context,
          gap_ms: gap,
        },
      };
      bus.push(env);
    }
  }

  const runner = createIdleTickRunner({
    listen: deps.listen,
    log,
    presentMaxIdleMs: present_max_idle_ms,
    onStart: () => {
      lastInteractionTs = now();
    },
    onTick,
  });

  return { start: runner.start, stop: runner.stop, noteInteraction };
}
