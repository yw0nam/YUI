/** Whether noticing is active and the source that asks the decision model for a speaking reason. */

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
import type { DecisionProvider } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type {
  SpeakingReason,
  SpeakingReasonsSettings,
} from "../../../settings/noticing/speaking-reasons-settings";
import { buildDecisionState, localDay, RECENT_WINDOW_MINUTES } from "./decision-state";
import {
  BREAK_DROP_MS,
  BREAK_IDLE_MS,
  createPresenceTracker,
  createSettleDetector,
  type MomentKind,
  type WindowNow,
} from "./moments";

const HOURLY_RETRY_MS = 3_600_000;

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

export function noticingActive(
  settings: Pick<NoticingSettings, "enabled" | "paused" | "provider" | "accepted">,
): boolean {
  return settings.enabled && !settings.paused && settings.accepted[settings.provider];
}

export interface NoticingConnection {
  provider: DecisionProvider;
  address?: string;
  key: string;
}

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
  connection: () => NoticingConnection;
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
  active(): boolean;
  /** active() and the decision model may be asked now; reads only. */
  takesOver(): boolean;
  /** A due idle cue handed over by the proactive source. */
  quiet(): void;
  /** A newly deliverable batched signal group arrived. */
  news(): void;
  /** Settings changed: aborts and clears work when inactive or an excluded app is in front. */
  settingsChanged(): void;
  /** The connection changed: a refused or used-up answer is forgotten. */
  connectionChanged(): void;
  /** A turn ended ok; records the spoken line and spends a one-use row when text was spoken. */
  onTurnSpoken(env: BusEnvelope, spokeText: boolean): void;
}

interface HeldReason {
  reason: SpeakingReason;
  moment: MomentKind;
  window: WindowNow;
  earlier?: { app: string; title: string; day: string };
  pickedAt: number;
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

export function createNoticingSource(deps: NoticingSourceDeps): NoticingSource {
  const now = deps.now ?? Date.now;
  const log = deps.logger ?? createLogger("noticing-source");
  const settle = createSettleDetector();
  const presence = createPresenceTracker();
  let currentWindow: WindowNow | null = null;
  let lastFrontApp: string | null = null;
  let lastTick: LastTick | null = null;
  let pendingMoment: MomentKind | null = null;
  let held: HeldReason | null = null;
  let inFlight: AbortController | null = null;
  let lastLines: { reason: string; line: string; at: number }[] = [];
  let refusedSignature: string | null = null;
  let lastUsedUpAt: number | null = null;

  const active = (): boolean => noticingActive(deps.settings());
  const excludedFront = (): boolean => deps.isExcluded(lastFrontApp);
  const signature = (): string => {
    const connection = deps.connection();
    return `${connection.provider}\n${connection.address ?? ""}\n${connection.key}`;
  };

  function abortInFlight(): void {
    const controller = inFlight;
    inFlight = null;
    controller?.abort();
  }

  function healthAllows(): boolean {
    const health = deps.health.get();
    if (health.kind === "refused") {
      if (refusedSignature !== null && refusedSignature !== signature()) {
        deps.health.set({ kind: "ok" });
        return true;
      }
      return false;
    }
    if (health.kind === "used_up") {
      if (health.resetsAt !== undefined) {
        const at = Date.parse(health.resetsAt);
        return Number.isNaN(at) || now() >= at;
      }
      return lastUsedUpAt === null || now() - lastUsedUpAt >= HOURLY_RETRY_MS;
    }
    return true;
  }

  function noteOk(): void {
    if (deps.health.get().kind !== "ok") deps.health.set({ kind: "ok" });
    refusedSignature = null;
    lastUsedUpAt = null;
  }

  function writeFailure(failure: DecisionFailure, moment: MomentKind, ms: number): void {
    if (failure.kind === "refused") {
      refusedSignature = signature();
      deps.health.set({ kind: "refused" });
    } else if (failure.kind === "used_up") {
      lastUsedUpAt = now();
      deps.health.set({
        kind: "used_up",
        ...(failure.resetsAt === undefined ? {} : { resetsAt: failure.resetsAt }),
      });
    } else {
      deps.health.set({ kind: "unreachable" });
    }
    log.warn("decision", { moment, reason: "none", probability: 0, tokens: 0, ms });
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

  function releaseHeld(): void {
    if (!held) return;
    const ts = now();
    if (ts - held.pickedAt >= BREAK_DROP_MS) {
      held = null;
      return;
    }
    const tick = lastTick;
    if (!tick) return;
    const appChanged = tick.app !== null && tick.app !== held.window.app;
    const idleForBreak = tick.present && tick.idleMs >= BREAK_IDLE_MS;
    if (!appChanged && !idleForBreak) return;
    if (!canStartNow()) {
      pendingMoment = held.moment;
      held = null;
      return;
    }
    const ready = held;
    held = null;
    pushNotice(ready.reason, ready.moment, ready.window, ready.earlier);
  }

  function flush(): void {
    if (!active() || excludedFront() || inFlight) return;
    if (held) {
      releaseHeld();
      return;
    }
    if (pendingMoment === null) return;
    if (!canStartNow()) return;
    if (!healthAllows()) {
      pendingMoment = null;
      return;
    }
    const moment = pendingMoment;
    pendingMoment = null;
    void ask(moment);
  }

  function noteMoment(moment: MomentKind): void {
    if (!active() || excludedFront() || inFlight || held) return;
    pendingMoment = moment;
    flush();
  }

  async function ask(moment: MomentKind): Promise<void> {
    const controller = new AbortController();
    inFlight = controller;
    try {
      const recent = await deps.recent(RECENT_WINDOW_MINUTES);
      if (controller.signal.aborted) return;
      const window = currentWindow ?? lastWindowOf(recent);
      if (!window) return;
      const similar = window.title === "" ? [] : await deps.similar(window.title);
      if (controller.signal.aborted) return;

      const rows = deps.reasons().entries.filter((row) => row.enabled);
      if (rows.length === 0) return;
      if (!active() || excludedFront()) return;
      if (!healthAllows()) return;
      if (!canStartNow()) {
        pendingMoment = moment;
        return;
      }

      const options: Record<string, string> = {};
      for (const row of rows) options[row.id] = `${row.applies} Not when: ${row.skips}`;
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
      const askedConnection = signature();
      const started = now();
      let result: DecisionAnswer | DecisionFailure;
      try {
        result = await deps.decide({ state, question: QUESTION, options }, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        log.warn("decision_failed", { moment, error: String(err) });
        return;
      }
      if (controller.signal.aborted) return;
      if (signature() !== askedConnection) return;
      const ms = now() - started;
      if (!active() || excludedFront()) return;

      if ("kind" in result) {
        writeFailure(result, moment, ms);
        return;
      }
      noteOk();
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
        pendingMoment = moment;
        return;
      }
      const earlier = earlierOf(similar);
      if (picked.row.timing === "break") {
        held = {
          reason: picked.row,
          moment,
          window,
          ...(earlier === undefined ? {} : { earlier }),
          pickedAt: now(),
        };
        return;
      }
      pushNotice(picked.row, moment, window, earlier);
    } catch (err) {
      if (!controller.signal.aborted) {
        log.warn("decision_failed", { moment, error: String(err) });
      }
    } finally {
      if (inFlight === controller) inFlight = null;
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
      abortInFlight();
      pendingMoment = null;
      held = null;
      settle.reset();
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
    start: () => runner.start(),
    stop(): void {
      runner.stop();
      abortInFlight();
      pendingMoment = null;
      held = null;
      settle.reset();
      presence.reset();
    },
    active,
    takesOver: active,
    quiet(): void {
      if (!active() || excludedFront() || !deps.reasons().quiet) return;
      noteMoment("quiet");
    },
    news(): void {
      if (!active() || excludedFront()) return;
      noteMoment("news");
    },
    settingsChanged(): void {
      if (!active() || excludedFront()) {
        abortInFlight();
        pendingMoment = null;
        held = null;
      }
      if (!active()) {
        settle.reset();
        presence.reset();
        lastTick = null;
      }
    },
    connectionChanged(): void {
      abortInFlight();
      held = null;
      if (deps.health.get().kind !== "ok") deps.health.set({ kind: "ok" });
      refusedSignature = null;
      lastUsedUpAt = null;
    },
    onTurnSpoken(env: BusEnvelope, spokeText: boolean): void {
      if (!spokeText || env.event_name !== "proactive.noticed" || env.source !== "noticing") {
        return;
      }
      const reason = env.payload?.reason;
      if (typeof reason !== "string" || reason === "") return;
      lastLines = [...lastLines, { reason, line: deps.getSpokenLine() ?? "", at: now() }].slice(-5);
      const row = deps.reasons().entries.find((item) => item.id === reason);
      if (row?.once === true) deps.spendReason?.(row.id);
    },
  };
}
