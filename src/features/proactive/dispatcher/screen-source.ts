/**
 * screen_source — frontmost-app transition firing source.
 *
 * Subscribes to the shared `os_event` channel, reads bare `os_idle_tick`, and runs a dwell
 * state machine over the frontmost app carried on each tick. Two transitions fire
 * `proactive.screen_<transition>` (tier2):
 *  - `app_switched`: the departed app held the foreground for `prev_dwell_ms` and the new app
 *    then held it for `settle_ms`.
 *  - `long_session`: one app has held the foreground for `long_session_ms`, re-marking each period.
 *
 * The clock is keyed on app identity alone — the frontmost tracker's `since` restamps on
 * title-only changes, so this source keeps its own and a title change is never a transition.
 * A tick with no frontmost app carries no identity and holds the clock where it is.
 *
 * Presence lapsing resets both clocks: time away never counts toward a dwell or a session.
 *
 * Any transition is refused when the feature is off or the user is away: refused transitions are
 * consumed and not retried (`app_switched` clears its pending switch; `long_session` advances to the
 * next mark). Only `not_present` refusals are reported to `onRefused`. Every accepted transition
 * pushes onto the bus and re-anchors the idle-cue gap so proactive cues do not pile onto it.
 *
 * firing ≠ judgment: this only produces a candidate event; the backend decides
 * whether/what to speak.
 */

import type { ScreenConfig } from "../../../config/validators/screen";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";

const log = createLogger("screen-source");

type ScreenTransition = "app_switched" | "long_session";

type RefusalReason = "disabled" | "not_present";

/** The app left behind by an identity change, awaiting the new app's settle. */
interface PendingSwitch {
  app: string;
  dwell_ms: number;
}

interface ScreenSourceDeps {
  bus: Pick<EventBus, "push">;
  present_max_idle_ms: number;
  /** Read inside the tick handler — thresholds stay editable without restarting the source. */
  getConfig: () => ScreenConfig;
  /** Read inside the tick handler — gates firing without stopping the subscription. */
  isEnabled: () => boolean;
  /** Re-anchors the idle-cue gap on a fire. */
  noteInteraction?: () => void;
  /** Reports a fire refused because the user was away, with the envelope it would have pushed. */
  onRefused?: (env: BusEnvelope) => void;
  /** Injectable channel listen; defaults to the resolved Tauri `listen`. */
  listen?: OsEventListen;
  /** Whether an app's windows are hidden while noticing is on. */
  hiddenApp?: (app?: string) => boolean;
  /** Injectable clock; defaults to Date.now. */
  now?: () => number;
}

export interface ScreenSource {
  start(): Promise<void>;
  stop(): void;
}

const toMin = (ms: number): number => Math.round(ms / 60_000);

export function createScreenSource(deps: ScreenSourceDeps): ScreenSource {
  const { bus, present_max_idle_ms, getConfig, isEnabled } = deps;
  const now = deps.now ?? Date.now;

  let currentApp: string | undefined;
  let appSince: number | undefined;
  let pending: PendingSwitch | undefined;
  /** Start of the current long-session period; re-stamped on each mark and each app change. */
  let markedAt: number | undefined;

  function suppressionReason(present: boolean): RefusalReason | undefined {
    if (!isEnabled()) return "disabled";
    if (!present) return "not_present";
    return undefined;
  }

  function fire(env: BusEnvelope, fields: Record<string, unknown>): void {
    bus.push(env);
    deps.noteInteraction?.();
    log.info("fire", fields);
  }

  function resetClocks(): void {
    currentApp = undefined;
    appSince = undefined;
    pending = undefined;
    markedAt = undefined;
  }

  function onTick({ present, payload }: IdleTick): void {
    const ts = now();
    const rawApp = payload.data.frontmost_app ?? undefined;
    if (rawApp !== undefined && deps.hiddenApp?.(rawApp) === true) {
      resetClocks();
      return;
    }
    const app = rawApp;
    const cfg = getConfig();

    // App identity only; the window title never enters the comparison.
    if (present && app !== undefined && app !== currentApp) {
      pending =
        currentApp !== undefined && appSince !== undefined
          ? { app: currentApp, dwell_ms: ts - appSince }
          : undefined;
      log.debug("transition", { from_dwell_ms: pending?.dwell_ms });
      currentApp = app;
      appSince = ts;
      markedAt = ts;
    }

    const held = appSince === undefined ? 0 : ts - appSince;
    let transition: ScreenTransition | undefined;
    let from: PendingSwitch | undefined;
    if (pending !== undefined && held >= cfg.settle_ms) {
      if (pending.dwell_ms >= cfg.prev_dwell_ms && deps.hiddenApp?.(pending.app) !== true) {
        transition = "app_switched";
        from = pending;
      }
      // Consumed either way: a settled switch is decided once, never re-examined.
      pending = undefined;
    } else if (markedAt !== undefined && ts - markedAt >= cfg.long_session_ms) {
      transition = "long_session";
      markedAt = ts;
    }

    if (transition !== undefined) {
      const dwell_min = toMin(held);
      const fromFields = from ? { from_app: from.app, from_dwell_min: toMin(from.dwell_ms) } : {};
      const env: BusEnvelope = {
        source: "screen_watcher",
        event_name: `proactive.screen_${transition}`,
        ts,
        payload: { transition, app: currentApp, dwell_min, ...fromFields },
      };
      const reason = suppressionReason(present);
      if (reason) {
        log.info("fire.suppressed", { transition, reason });
        if (reason === "not_present") {
          try {
            deps.onRefused?.(env);
          } catch (err) {
            log.debug("refused_record_failed", { error: String(err) });
          }
        }
      } else {
        fire(env, {
          transition,
          dwell_min,
          ...(from ? { from_dwell_min: toMin(from.dwell_ms) } : {}),
        });
      }
    }

    if (!present) resetClocks();
  }

  const runner = createIdleTickRunner({
    listen: deps.listen,
    log,
    presentMaxIdleMs: present_max_idle_ms,
    onTick,
  });

  return { start: runner.start, stop: runner.stop };
}
