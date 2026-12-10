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
 * A candidate is refused when the feature is off or the user is away; a refused `long_session`
 * mark is skipped, not queued — the next fire is the next mark. Every other transition pushes:
 * the dispatcher's waiting list holds what cannot speak now and keeps the newest three. Every fire
 * re-anchors the idle-cue gap so proactive cues do not pile onto it.
 *
 * firing ≠ judgment: this only produces a candidate event; the backend decides
 * whether/what to speak.
 */

import type { ScreenConfig } from "../../../config/validators/screen";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import {
  buildSkipRecord,
  type ScreenSkipRecord,
  type SkipReason,
} from "../../../io/chat/record/turn-record-log";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { subscribeOsEvent } from "../../../io/window/tauri-listen";
import { createLogger } from "../../../logger";

const log = createLogger("screen-source");

type ScreenTransition = "app_switched" | "long_session";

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
  /** Skip-record JSONL sink — best-effort disk log of suppressed fires for analysis. */
  appendSkipRecord?: (record: ScreenSkipRecord) => void;
  /** Reports a fire refused because the user was away, with the envelope it would have pushed. */
  onRefused?: (env: BusEnvelope) => void;
  /** Injectable channel listen; defaults to the resolved Tauri `listen`. */
  listen?: OsEventListen;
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

  let unlisten: (() => void) | undefined;

  let currentApp: string | undefined;
  let appSince: number | undefined;
  let pending: PendingSwitch | undefined;
  /** Start of the current long-session period; re-stamped on each mark and each app change. */
  let markedAt: number | undefined;

  function suppressionReason(present: boolean): SkipReason | undefined {
    if (!isEnabled()) return "disabled";
    if (!present) return "not_present";
    return undefined;
  }

  function fire(
    transition: ScreenTransition,
    ts: number,
    dwellMs: number,
    from: PendingSwitch | undefined,
  ): void {
    const dwell_min = toMin(dwellMs);
    const fromFields = from ? { from_app: from.app, from_dwell_min: toMin(from.dwell_ms) } : {};
    const env: BusEnvelope = {
      source: "screen_watcher",
      event_name: `proactive.screen_${transition}`,
      ts,
      payload: { transition, app: currentApp, dwell_min, ...fromFields },
    };
    bus.push(env);
    deps.noteInteraction?.();
    log.info("fire", { transition, app: currentApp, dwell_min, ...fromFields });
  }

  function resetClocks(): void {
    currentApp = undefined;
    appSince = undefined;
    pending = undefined;
    markedAt = undefined;
  }

  function onTick(payload: OsEventPayload): void {
    if (payload.event_name !== "os_idle_tick") return;
    const idle = payload.data.os_idle_ms;
    // Null idle (e.g. Windows) carries no presence signal — ignore entirely.
    if (idle == null) return;

    const present = idle <= present_max_idle_ms;
    const ts = now();
    const app = payload.data.frontmost_app ?? undefined;
    const cfg = getConfig();

    // App identity only; the window title never enters the comparison.
    if (present && app !== undefined && app !== currentApp) {
      pending =
        currentApp !== undefined && appSince !== undefined
          ? { app: currentApp, dwell_ms: ts - appSince }
          : undefined;
      log.debug("transition", { from: currentApp, to: app, from_dwell_ms: pending?.dwell_ms });
      currentApp = app;
      appSince = ts;
      markedAt = ts;
    }

    const held = appSince === undefined ? 0 : ts - appSince;
    let transition: ScreenTransition | undefined;
    let from: PendingSwitch | undefined;
    if (pending !== undefined && held >= cfg.settle_ms) {
      if (pending.dwell_ms >= cfg.prev_dwell_ms) {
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
      const reason = suppressionReason(present);
      if (reason) {
        log.info("fire.suppressed", { transition, reason, app: currentApp });
        try {
          deps.appendSkipRecord?.(buildSkipRecord({ ts, reason, transition }));
        } catch (err) {
          log.debug("skip_record_append_failed", { error: String(err) });
        }
      } else {
        fire(transition, ts, held, from);
      }
    }

    if (!present) resetClocks();
  }

  async function start(): Promise<void> {
    if (unlisten) return;
    unlisten = await subscribeOsEvent({ listen: deps.listen, onTick, log });
  }

  function stop(): void {
    unlisten?.();
    unlisten = undefined;
  }

  return { start, stop };
}
