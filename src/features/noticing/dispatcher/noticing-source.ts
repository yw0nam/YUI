/** Whether noticing is active or takes over, and the source that asks the decision model for a speaking reason. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import type { ActivityEntry } from "../../../io/activity/activity-client";
import {
  DECISION_NONE,
  type DecisionAnswer,
  type DecisionDecideInput,
  type DecisionFailure,
  type DecisionQuestion,
} from "../../../io/decision/decision-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger, type Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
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

/** The answer's probability must reach this bar to pick the reason. */
const READINESS_BAR: Record<SpeakingReason["readiness"], number> = {
  low: 0.9,
  normal: 0.75,
  high: 0.6,
};

const QUESTION: DecisionQuestion = {
  id: "reason",
  instructions:
    "Pick the one speaking reason that applies to what the user is doing now, or z_none if none applies. Do not pick a reason for something she has just spoken about.",
};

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
  getWaitingThreadTitles: () => string[];
  getCardText: () => string;
  getConversation: () => { role: "user" | "assistant"; text: string }[];
  getSpokenLine: () => string | undefined;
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
  let lastLines: { reason: string; line: string; at: number }[] = [];
  let stopped = false;

  const active = (): boolean => {
    const settings = deps.settings();
    return settings.enabled && !settings.paused && settings.accepted[settings.provider];
  };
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

  function pickReason(
    answer: DecisionAnswer,
    rows: readonly SpeakingReason[],
  ): { row: SpeakingReason | null; probability: number } {
    const probability = answer.probabilities[answer.choice] ?? 0;
    const row = rows.find((item) => item.id === answer.choice);
    if (!row || answer.choice === DECISION_NONE) return { row: null, probability };
    return probability >= READINESS_BAR[row.readiness]
      ? { row, probability }
      : { row: null, probability };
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
    if (held) {
      const outcome = releaseHeld();
      if (outcome === "pushed") return;
    }
    if (inFlight || pendingMoment === null) return;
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

      const rows = deps.reasons().entries.filter((row) => row.enabled);
      if (rows.length === 0) return;
      if (!active() || excludedFront()) return;
      if (!health.canAsk()) return;
      if (!canStartNow()) {
        pendingMoment = pendingMoment ?? moment;
        return;
      }

      const options: Record<string, string> = {};
      for (const row of rows) {
        const skips = row.skips.trim();
        options[row.id] = skips === "" ? row.applies : `${row.applies} Not when: ${row.skips}`;
      }
      const state = buildDecisionState({
        now: now(),
        window,
        recent,
        similar,
        threadTitles: deps.getWaitingThreadTitles(),
        card: deps.getCardText(),
        lastLines,
        ...(deps.settings().sendConversation ? { conversation: deps.getConversation() } : {}),
      });
      const started = now();
      let result: DecisionAnswer | DecisionFailure;
      try {
        result = await deps.decide({ state, question: QUESTION, options }, run.controller.signal);
      } catch (err) {
        if (run.controller.signal.aborted) return;
        log.warn("decision_failed", { moment, error: String(err) });
        return;
      }
      if (run.controller.signal.aborted) return;
      const ms = now() - started;
      if (!active() || excludedFront()) return;

      if ("kind" in result) {
        health.noteFailure(result);
        log.warn("decision", { moment, kind: result.kind, probability: 0, tokens: 0, ms });
        return;
      }
      health.noteOk();
      const picked = pickReason(
        result,
        deps.reasons().entries.filter((row) => row.enabled),
      );
      log.warn("decision", {
        moment,
        reason: picked.row?.id ?? "none",
        probability: picked.probability,
        tokens: result.inputTokens,
        ms,
      });
      if (!picked.row) return;
      if (!canStartNow()) {
        pendingMoment = pendingMoment ?? moment;
        return;
      }
      const earlier = earlierOf(similar);
      if (picked.row.timing === "break") {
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
      if (!run.controller.signal.aborted && !stopped && active()) flush();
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
      const line = deps.getSpokenLine() ?? "";
      for (const reason of reasons) {
        lastLines = [...lastLines, { reason, line, at: now() }].slice(-5);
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
