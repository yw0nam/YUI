/** Whether noticing is active or takes over, and the source that asks the decision model for a speaking reason. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger, type Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import {
  isNoticingActive,
  type NoticingSettings,
} from "../../../settings/noticing/noticing-settings";
import type {
  SpeakingReason,
  SpeakingReasonsSettings,
} from "../../../settings/noticing/speaking-reasons-settings";
import { createNoticingHealth } from "./decision-health";
import { buildDecisionState, localDay, RECENT_WINDOW_MINUTES } from "./decision-state";
import {
  BREAK_DROP_MS,
  BREAK_IDLE_MS,
  createPresenceTracker,
  createSettleDetector,
  type MomentKind,
  type WindowNow,
} from "./moments";
import { buildReasonQuestions, pickReason } from "./reason-questions";

export interface NoticingSourceDeps {
  bus: Pick<{ push(env: BusEnvelope): boolean }, "push">;
  canStart: (env: BusEnvelope) => boolean;
  decide: (
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ) => Promise<DecisionAnswer | DecisionFailure>;
  now?: () => number;
  listen?: OsEventListen;
  settings: () => NoticingSettings;
  reasons: () => SpeakingReasonsSettings;
  health: { get(): DecisionHealth; set(health: DecisionHealth): void };
  isExcluded: (app: string | null | undefined) => boolean;
  presentMaxIdleMs: () => number;
  recent: (minutes: number) => Promise<ActivityEntry[]>;
  similar: (title: string) => Promise<ActivityEntry[]>;
  facts: (app: string, title: string) => Promise<ActivityFacts>;
  getWaitingThreadTitles: () => string[];
  getCardText: () => string;
  spendReason?: (id: string) => void;
  logger?: Logger;
}

export interface NoticingSource {
  start(): Promise<void>;
  stop(): void;
  /** Switch on, not paused, and the chosen provider's key accepted. */
  active(): boolean;
  /** active() and the decision model may be asked now; reads only. */
  takesOver(): boolean;
  /** A due idle cue handed over by the proactive source. */
  quiet(): void;
  /** A newly deliverable Thread group arrived. */
  news(): void;
  /** Settings changed: aborts and clears work when inactive. */
  settingsChanged(): void;
  /** The connection changed: a request in flight is aborted and the last answer forgotten. */
  connectionChanged(): void;
  /** A turn ended ok; records spoken lines, spends one-use rows and logs how each reason ended. */
  onTurnSpoken(env: BusEnvelope, spokeText: boolean): void;
  /** The record's deleted span must not be sent: clears request, held, pending and current window. */
  activityDeleted(): void;
}

type HeldDropWhy = "after 10 minutes" | "row gone" | "replaced" | "deleted";

interface HeldReason {
  reason: SpeakingReason;
  moment: MomentKind;
  window: WindowNow;
  earlier?: { app: string; title: string; day: string };
  pickedAt: number;
}

interface InFlight {
  controller: AbortController;
  moment: MomentKind;
}

interface LastTick {
  app: string | null;
  idleMs: number;
  present: boolean;
}

function lastWindowOf(entries: readonly ActivityEntry[]): WindowNow | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.type === "app_change" && entry.app !== null) {
      return { app: entry.app, title: entry.title ?? "" };
    }
  }
  return null;
}

function earlierOf(similar: readonly ActivityEntry[]): HeldReason["earlier"] {
  const entry = similar.find((item) => item.type === "app_change");
  if (!entry) return undefined;
  return { app: entry.app ?? "", title: entry.title ?? "", day: localDay(entry.ts) };
}

function noticedReasonOf(env: unknown): string | null {
  if (env === null || typeof env !== "object") return null;
  const raw = env as BusEnvelope;
  if (raw.event_name !== "proactive.noticed" || raw.source !== "noticing") return null;
  const reason = raw.payload?.reason;
  return typeof reason === "string" && reason !== "" ? reason : null;
}

function sameReason(a: SpeakingReason, b: SpeakingReason): boolean {
  return (
    a.id === b.id &&
    a.label === b.label &&
    a.applies === b.applies &&
    a.skips === b.skips &&
    a.timing === b.timing &&
    a.readiness === b.readiness &&
    a.enabled === b.enabled &&
    a.by === b.by &&
    a.until === b.until &&
    a.once === b.once
  );
}

export function createNoticingSource(deps: NoticingSourceDeps): NoticingSource {
  const now = deps.now ?? Date.now;
  const log = deps.logger ?? createLogger("noticing-source");
  const health = createNoticingHealth({
    get: deps.health.get,
    set: deps.health.set,
    now,
  });
  const settle = createSettleDetector();
  const presence = createPresenceTracker();
  let currentWindow: WindowNow | null = null;
  let lastFrontApp: string | null = null;
  let lastTick: LastTick | null = null;
  let pendingMoment: MomentKind | null = null;
  let held: HeldReason | null = null;
  let inFlight: InFlight | null = null;
  let stopped = false;

  const active = (): boolean => isNoticingActive(deps.settings());
  const takesOver = (): boolean => active() && health.canAsk();
  const excludedFront = (): boolean => deps.isExcluded(lastFrontApp);

  function abortInFlight(requeue: boolean): void {
    const current = inFlight;
    if (!current) return;
    inFlight = null;
    current.controller.abort();
    if (requeue) pendingMoment = pendingMoment ?? current.moment;
  }

  function clearWork(): void {
    abortInFlight(false);
    pendingMoment = null;
    held = null;
  }

  function dropHeld(why: HeldDropWhy): void {
    if (!held) return;
    const reason = held.reason.id;
    held = null;
    log.warn("reason_ended", { reason, outcome: "dropped", why });
  }

  function pushNotice(
    reason: SpeakingReason,
    moment: MomentKind,
    window: WindowNow,
    earlier: HeldReason["earlier"],
  ): void {
    deps.bus.push({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: now(),
      payload: {
        reason: reason.id,
        label: reason.label,
        applies: reason.applies,
        moment,
        window: { app: window.app, title: window.title },
        ...(earlier === undefined ? {} : { earlier }),
      },
    });
  }

  const canStartNow = (): boolean =>
    deps.canStart({ source: "noticing", event_name: "proactive.noticed", ts: now(), payload: {} });

  function releaseHeld(): "pushed" | "wait" | "cleared" {
    if (!held) return "cleared";
    const tick = lastTick;
    if (!tick) return "wait";
    const appChanged = tick.app !== null && tick.app !== held.window.app;
    const idleForBreak = tick.present && tick.idleMs >= BREAK_IDLE_MS;
    if (!appChanged && !idleForBreak) return "wait";
    if (!canStartNow()) {
      pendingMoment = pendingMoment ?? held.moment;
      held = null;
      return "cleared";
    }
    const row = deps.reasons().entries.find((item) => item.id === held!.reason.id && item.enabled);
    if (!row) {
      dropHeld("row gone");
      return "cleared";
    }
    const ready = held;
    held = null;
    pushNotice(row, ready.moment, ready.window, ready.earlier);
    return "pushed";
  }

  function flush(): void {
    if (stopped || !active()) return;
    if (held && now() - held.pickedAt >= BREAK_DROP_MS) dropHeld("after 10 minutes");
    if (excludedFront()) return;
    if (inFlight) return;
    if (held) {
      const outcome = releaseHeld();
      if (outcome === "pushed") return;
    }
    if (pendingMoment === null) return;
    if (!health.canAsk()) return;
    if (!canStartNow()) return;
    const moment = pendingMoment;
    pendingMoment = null;
    void ask(moment);
  }

  function noteMoment(moment: MomentKind): void {
    if (stopped || !active()) return;
    pendingMoment = moment;
    flush();
  }

  async function ask(moment: MomentKind): Promise<void> {
    const run: InFlight = { controller: new AbortController(), moment };
    inFlight = run;
    try {
      const recent = await deps.recent(RECENT_WINDOW_MINUTES);
      if (run.controller.signal.aborted) return;
      const window = currentWindow ?? lastWindowOf(recent);
      if (!window) return;
      const similar = window.title === "" ? [] : await deps.similar(window.title);
      if (run.controller.signal.aborted) return;
      const facts = await deps.facts(window.app, window.title);
      if (run.controller.signal.aborted) return;

      const rows = deps.reasons().entries.filter((row) => row.enabled);
      if (rows.length === 0) return;
      if (!active() || excludedFront()) return;
      if (!health.canAsk()) return;
      if (!canStartNow()) {
        pendingMoment = pendingMoment ?? moment;
        return;
      }

      const questions = buildReasonQuestions(rows);
      const state = buildDecisionState({
        now: now(),
        window,
        recent,
        similar,
        threadTitles: deps.getWaitingThreadTitles(),
        card: deps.getCardText(),
        facts,
      });
      const started = now();
      let result: DecisionAnswer | DecisionFailure;
      try {
        result = await deps.decide({ state, questions }, run.controller.signal);
      } catch (err) {
        if (run.controller.signal.aborted) return;
        log.warn("decision_failed", { moment, error: String(err) });
        return;
      }
      if (run.controller.signal.aborted) return;
      const ms = now() - started;
      if (!active() || excludedFront()) return;
      const asked = Object.keys(questions).length;

      if ("kind" in result) {
        health.noteFailure(result);
        log.warn("decision", { moment, kind: result.kind, probability: 0, tokens: 0, ms, asked });
        return;
      }
      health.noteOk();
      const picked = pickReason(rows, result.probabilities);
      log.warn("decision", {
        moment,
        reason: picked?.row.id ?? "none",
        probability: picked?.probability ?? 0,
        tokens: result.inputTokens,
        ms,
        asked,
      });
      if (!picked) return;
      const current = deps.reasons().entries.find((row) => row.id === picked.row.id);
      if (!current?.enabled || !sameReason(current, picked.row)) return;
      const front = currentWindow;
      if (front !== null && front.app !== window.app) return;
      if (!canStartNow()) {
        pendingMoment = pendingMoment ?? moment;
        return;
      }
      const earlier = earlierOf(similar);
      if (picked.row.timing === "break") {
        if (held?.reason.id === picked.row.id) return;
        if (held) dropHeld("replaced");
        held = {
          reason: picked.row,
          moment,
          window,
          ...(earlier === undefined ? {} : { earlier }),
          pickedAt: now(),
        };
        return;
      }
      if (held) dropHeld("replaced");
      pushNotice(picked.row, moment, window, earlier);
    } catch (err) {
      if (!run.controller.signal.aborted) {
        log.warn("decision_failed", { moment, error: String(err) });
      }
    } finally {
      if (inFlight === run) inFlight = null;
    }
  }

  function onTick(tick: IdleTick): void {
    const ts = now();
    const data = tick.payload.data;
    const app = data.frontmost_app ?? null;
    const title = data.frontmost_title ?? null;
    lastFrontApp = app;
    currentWindow = app === null ? null : { app, title: title ?? "" };
    if (!active()) return;
    if (excludedFront()) {
      abortInFlight(true);
      settle.reset();
      flush();
      return;
    }
    const present = tick.idleMs <= deps.presentMaxIdleMs();
    const cameBack = presence.observe(ts, present);
    if (!present) {
      settle.reset();
    } else {
      const settled = settle.observe(ts, currentWindow);
      if (settled) noteMoment("settle");
    }
    if (cameBack) noteMoment("came_back");
    lastTick = { app, idleMs: tick.idleMs, present };
    flush();
  }

  const runner = createIdleTickRunner({ listen: deps.listen, log, onTick });

  return {
    start(): Promise<void> {
      stopped = false;
      return runner.start();
    },
    stop(): void {
      stopped = true;
      runner.stop();
      clearWork();
      settle.reset();
      presence.reset();
      lastTick = null;
    },
    active,
    takesOver,
    quiet(): void {
      if (!deps.reasons().quiet) return;
      noteMoment("quiet");
    },
    news(): void {
      noteMoment("news");
    },
    settingsChanged(): void {
      if (!active()) {
        clearWork();
        settle.reset();
        presence.reset();
        lastTick = null;
        return;
      }
      if (excludedFront()) {
        abortInFlight(true);
        flush();
        return;
      }
      flush();
    },
    connectionChanged(): void {
      abortInFlight(true);
      health.reset();
    },
    onTurnSpoken(env: BusEnvelope, spokeText: boolean): void {
      const reasons: string[] = [];
      const top = noticedReasonOf(env);
      if (top !== null) reasons.push(top);
      const waited = env.payload?.waited;
      if (Array.isArray(waited)) {
        for (const member of waited) {
          const reason = noticedReasonOf(member);
          if (reason !== null) reasons.push(reason);
        }
      }
      for (const reason of reasons) {
        log.warn("reason_ended", { reason, outcome: spokeText ? "spoken" : "silent" });
      }
      if (!spokeText) return;
      for (const reason of reasons) {
        const row = deps.reasons().entries.find((item) => item.id === reason);
        if (row?.once === true) deps.spendReason?.(row.id);
      }
    },
    activityDeleted(): void {
      if (held) dropHeld("deleted");
      clearWork();
      currentWindow = null;
      settle.reset();
    },
  };
}
