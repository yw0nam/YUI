/** Whether noticing is active or takes over, and the source that asks the decision model for a speaking reason. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { Lull } from "../../../dispatcher/core/lull";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import { createLogger, type Logger } from "../../../logger";
import { localDay } from "../../../settings/local-day";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import {
  isNoticingActive,
  type NoticingSettings,
} from "../../../settings/noticing/noticing-settings";
import { noticingTakesOver } from "../../../settings/noticing/noticing-takes-over";
import {
  type SpeakingReason,
  type SpeakingReasonsSettings,
  sameReason,
} from "../../../settings/noticing/speaking-reasons-settings";
import { createNoticingHealth } from "./decision-health";
import { buildDecisionState, RECENT_WINDOW_MINUTES } from "./decision-state";
import { keepIncluded } from "./exclude";
import {
  createFinishedTurn,
  threadKey,
  type WaitingThread,
  windowOfPayload,
} from "./finished-turn";
import { createHeldReason, type HeldReason } from "./held-reason";
import { askIdleCue } from "./idle-cue";
import {
  createPresenceTracker,
  createSettleDetector,
  type IdleCue,
  type MomentKind,
  type WindowNow,
} from "./moments";
import { askableRows, pickAnswer } from "./reason-pick";
import { buildReasonQuestions } from "./reason-questions";

export type { WaitingThread } from "./finished-turn";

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
  getWaitingThreadTitles: () => WaitingThread[];
  /** The recent chat lines while the conversation switch is on; undefined while it is off. */
  getConversation: () => string[] | undefined;
  getCardText: () => string;
  spendReason?: (id: string) => void;
  logger?: Logger;
  /** The shared lull a break reason waits for. */
  lull: Pick<Lull, "isInLull" | "subscribe">;
  /** Whether her agent is connected; nothing is asked and noticing does not take over while false. */
  agentConnected: () => boolean;
}

export interface NoticingSource {
  start(): Promise<void>;
  stop(): void;
  /** Switch on, not paused, and the chosen provider's key accepted. */
  active(): boolean;
  /** active(), her agent is connected, the model may be asked, and an enabled unrested row exists. */
  takesOver(): boolean;
  /** active(), her agent is connected, and the model may be asked now (for the due idle cue). */
  cueAskable(): boolean;
  /** Whether a waiting noticed turn may still be sent now. */
  maySend(env: BusEnvelope): boolean;
  /** A due idle cue handed over by the proactive source. */
  quiet(cue: IdleCue): void;
  /** Settings changed: aborts and clears work when inactive. */
  settingsChanged(): void;
  /** The connection changed: a request in flight is aborted, an answer from earlier is forgotten. */
  connectionChanged(): void;
  /** A turn ended ok; notes what spoke, spends one-use rows and logs how each reason ended. */
  onTurnSpoken(env: BusEnvelope, spokeText: boolean): void;
  /** The record's deleted span must not be sent: clears request, held, pending, pairs and current window. */
  activityDeleted(): void;
}

interface MomentSlot {
  moment: WindowMoment;
  urgentAsked: boolean;
  window?: WindowNow;
}

interface InFlight {
  controller: AbortController;
  moment: AskingMoment;
  cue?: IdleCue;
  slot?: MomentSlot;
  withConversation: boolean;
}

type WindowMoment = MomentKind;
type AskingMoment = MomentKind | "quiet";

type Earlier = NonNullable<HeldReason["earlier"]>;

function lastWindowOf(entries: readonly ActivityEntry[]): WindowNow | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.type === "app_change" && entry.app !== null) {
      return { app: entry.app, title: entry.title ?? "" };
    }
  }
  return null;
}

function earlierOfPayload(value: unknown): Earlier | null {
  const window = windowOfPayload(value);
  const day =
    value !== null && typeof value === "object" ? (value as { day?: unknown }).day : undefined;
  return window && typeof day === "string" ? { ...window, day } : null;
}

function earlierOf(similar: readonly ActivityEntry[]): Earlier | undefined {
  const entry = similar.find((item) => item.type === "app_change");
  if (!entry) return undefined;
  return { app: entry.app ?? "", title: entry.title ?? "", day: localDay(entry.ts) };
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
  const finished = createFinishedTurn({
    now,
    log,
    reasons: () => deps.reasons(),
    currentWindow: () => currentWindow,
    ...(deps.spendReason === undefined ? {} : { spendReason: deps.spendReason }),
  });
  const restLogged = new Map<string, string>();
  let currentWindow: WindowNow | null = null;
  let lastFrontApp: string | null = null;
  let lastDeletedAt: number | null = null;
  let pendingMoment: MomentSlot | null = null;
  let pendingCue: IdleCue | null = null;
  let inFlight: InFlight | null = null;
  let stopped = false;
  let stopLull: (() => void) | null = null;

  const active = (): boolean => isNoticingActive(deps.settings());
  const agentReady = (): boolean => deps.agentConnected();
  const excludedFront = (): boolean => deps.isExcluded(lastFrontApp);
  const canAsk = (): boolean => health.canAsk();

  const waitingNow = (): WaitingThread[] => finished.waiting(deps.getWaitingThreadTitles());

  function askableNow(opts: { urgentOnly?: boolean; skipUrgent?: boolean } = {}) {
    const rows = deps
      .reasons()
      .entries.filter((row) => !opts.skipUrgent || row.timing !== "urgent");
    return askableRows({
      rows,
      today: localDay(now()),
      window: currentWindow ?? { app: "", title: "" },
      now: now(),
      repeat: finished.repeat,
      waitingThreadTitles: waitingNow().map((thread) => thread.title),
      urgentOnly: opts.urgentOnly === true,
    });
  }

  const hasUrgentRow = (): boolean => askableNow({ urgentOnly: true }).rows.length > 0;

  const sameWindow = (a: WindowNow | undefined, b: WindowNow | null): boolean =>
    a !== undefined && b !== null && a.app === b.app && a.title === b.title;

  const takesOver = (): boolean =>
    noticingTakesOver({
      settings: deps.settings(),
      health: deps.health.get(),
      agentConnected: deps.agentConnected(),
      reasons: deps.reasons().entries,
      now: now(),
    });
  const cueAskable = (): boolean => active() && agentReady() && canAsk();

  const windowsAllowed = (window: WindowNow, earlier?: Earlier): boolean => {
    const windows = [window, ...(earlier === undefined ? [] : [earlier])];
    return keepIncluded(windows, (item) => item.app, deps.isExcluded).length === windows.length;
  };

  function maySend(env: BusEnvelope): boolean {
    if (env.source !== "noticing") return true;
    if (!active() || !agentReady()) return false;
    if (lastDeletedAt !== null && env.ts <= lastDeletedAt) return false;
    const window = windowOfPayload(env.payload?.window);
    const earlier = earlierOfPayload(env.payload?.earlier);
    if (window === null) return true;
    return windowsAllowed(window, earlier ?? undefined);
  }

  function canStartFamily(urgent: boolean): boolean {
    return deps.canStart({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: now(),
      payload: urgent ? { urgent: true } : {},
    });
  }

  function pushReason(
    reason: SpeakingReason,
    moment: MomentKind,
    window: WindowNow,
    earlier: Earlier | undefined,
    threadIds?: readonly string[],
  ): boolean {
    if (!windowsAllowed(window, earlier)) return false;
    if (finished.repeat.seen(reason, window, now())) return false;
    const ts = now();
    const env: BusEnvelope = {
      source: "noticing",
      event_name: "proactive.noticed",
      ts,
      payload: {
        reason: reason.id,
        label: reason.label,
        applies: reason.applies,
        does: reason.does ?? "",
        moment,
        window: { app: window.app, title: window.title },
        ...(earlier === undefined ? {} : { earlier }),
        ...(reason.timing === "urgent" ? { urgent: true } : {}),
      },
    };
    if (reason.id === "missed") {
      finished.rememberMissed(ts, reason.id, threadIds ?? []);
    }
    deps.bus.push(env);
    return true;
  }

  const held = createHeldReason({
    now,
    lull: deps.lull,
    isExcluded: deps.isExcluded,
    row: (id) => deps.reasons().entries.find((row) => row.id === id),
    canStart: () => canStartFamily(false),
    push: (entry) => {
      pushReason(entry.reason, entry.moment, entry.window, entry.earlier, entry.threadIds);
    },
    drop: (entry, why) => {
      log.warn("reason_ended", { reason: entry.reason.id, outcome: "dropped", why });
    },
  });

  function abortInFlight(requeue: boolean): void {
    const current = inFlight;
    if (!current) return;
    inFlight = null;
    current.controller.abort();
    if (requeue) {
      if (current.cue !== undefined) pendingCue = pendingCue ?? current.cue;
      else if (current.slot) pendingMoment = pendingMoment ?? current.slot;
      else
        pendingMoment = pendingMoment ?? {
          moment: current.moment as WindowMoment,
          urgentAsked: false,
        };
    }
  }

  function clearWork(): void {
    abortInFlight(false);
    pendingMoment = null;
    pendingCue = null;
    held.clear();
  }

  function logResting(resting: readonly SpeakingReason[]): void {
    const day = localDay(now());
    for (const row of resting) {
      if (restLogged.get(row.id) === day) continue;
      restLogged.set(row.id, day);
      log.warn("reason_rested", { reason: row.id });
    }
  }

  function flush(): void {
    if (stopped || !active()) return;
    held.expire();
    held.prune();
    if (excludedFront()) return;
    if (!agentReady()) return;
    if (inFlight) return;
    if (held.get()) {
      const outcome = held.release();
      if (outcome === "pushed") return;
    }
    if (pendingMoment === null && pendingCue === null) return;
    if (!canAsk()) return;
    if (pendingMoment !== null) {
      const slot = pendingMoment;
      if (!canStartFamily(true)) return;
      const normalOk = canStartFamily(false);
      if (slot.urgentAsked) {
        if (!normalOk) return;
        if (!sameWindow(slot.window, currentWindow)) {
          pendingMoment = null;
          return;
        }
        if (askableNow({ skipUrgent: true }).rows.length === 0) {
          pendingMoment = null;
          return;
        }
        pendingMoment = null;
        void ask(slot.moment, undefined, { skipUrgent: true, slot });
        return;
      }
      if (!normalOk) {
        if (!hasUrgentRow()) {
          if (askableNow({}).rows.length === 0) pendingMoment = null;
          else {
            slot.urgentAsked = true;
            slot.window = currentWindow ?? undefined;
          }
          return;
        }
        void ask(slot.moment, undefined, { urgentOnly: true, slot });
        return;
      }
      if (currentWindow !== null && askableNow({}).rows.length === 0) {
        pendingMoment = null;
        return;
      }
      pendingMoment = null;
      void ask(slot.moment, undefined, { slot });
      return;
    }
    if (pendingCue === null || !canStartFamily(false)) return;
    const cue = pendingCue;
    pendingCue = null;
    void ask("quiet", cue);
  }

  function noteMoment(moment: WindowMoment): void {
    if (stopped || !active()) return;
    pendingMoment = { moment, urgentAsked: false };
    flush();
  }

  async function ask(
    moment: AskingMoment,
    cue?: IdleCue,
    options: { urgentOnly?: boolean; skipUrgent?: boolean; slot?: MomentSlot } = {},
  ): Promise<void> {
    const run: InFlight = {
      controller: new AbortController(),
      moment,
      ...(cue === undefined ? {} : { cue }),
      ...(options.slot === undefined ? {} : { slot: options.slot }),
      withConversation: false,
    };
    inFlight = run;
    try {
      const rawRecent = await deps.recent(RECENT_WINDOW_MINUTES);
      if (run.controller.signal.aborted) return;
      const recentNow = keepIncluded(rawRecent, (entry) => entry.app, deps.isExcluded);
      const window = currentWindow ?? lastWindowOf(recentNow);
      if (!window) return;
      if (!windowsAllowed(window)) return;
      if (options.slot && options.slot.window === undefined) options.slot.window = window;
      const rawSimilar = window.title === "" ? [] : await deps.similar(window.title);
      if (run.controller.signal.aborted) return;
      const facts = await deps.facts(window.app, window.title);
      if (run.controller.signal.aborted) return;

      const recent = keepIncluded(recentNow, (entry) => entry.app, deps.isExcluded);
      const similar = keepIncluded(rawSimilar, (entry) => entry.app, deps.isExcluded);
      if (!active() || excludedFront() || !agentReady()) return;
      if (!canAsk()) return;

      const waiting = waitingNow();
      const waitingTitles = waiting.map((thread) => thread.title);

      let questions: Record<string, string> = {};
      let rows: SpeakingReason[] = [];
      let urgentOnlyAsk = false;
      const slot =
        cue === undefined
          ? (options.slot ??
            ({ moment: moment as WindowMoment, urgentAsked: false } satisfies MomentSlot))
          : undefined;
      if (cue !== undefined) {
        if (!canStartFamily(false)) {
          pendingCue = pendingCue ?? cue;
          return;
        }
      } else {
        const urgentOk = canStartFamily(true);
        const normalOk = canStartFamily(false);
        if (!urgentOk) {
          if (slot) pendingMoment = pendingMoment ?? slot;
          return;
        }
        if (options.skipUrgent && !normalOk) {
          if (slot) {
            slot.urgentAsked = true;
            pendingMoment = pendingMoment ?? slot;
          }
          return;
        }
        const urgentOnly = options.urgentOnly === true || (!options.skipUrgent && !normalOk);
        urgentOnlyAsk = urgentOnly;
        if (urgentOnly && slot) pendingMoment = pendingMoment ?? slot;
        const inputRows = options.skipUrgent
          ? deps.reasons().entries.filter((row) => row.timing !== "urgent")
          : deps.reasons().entries;
        const askable = askableRows({
          rows: inputRows,
          today: localDay(now()),
          window,
          now: now(),
          repeat: finished.repeat,
          waitingThreadTitles: waitingTitles,
          urgentOnly,
        });
        logResting(askable.resting);
        rows = askable.rows;
        if (rows.length === 0) {
          return;
        }
        questions = buildReasonQuestions(rows);
      }

      const conversation = deps.getConversation();
      run.withConversation = conversation !== undefined;
      const state = buildDecisionState({
        now: now(),
        window,
        recent,
        similar,
        threadTitles: waitingTitles,
        card: deps.getCardText(),
        facts,
        ...(conversation === undefined ? {} : { conversation }),
      });
      if (cue !== undefined) {
        await askIdleCue({
          cue,
          state,
          decide: deps.decide,
          signal: run.controller.signal,
          health,
          now,
          log,
          canSend: () => active() && agentReady() && !excludedFront(),
          push: (env) => deps.bus.push(env),
        });
        return;
      }

      const started = now();
      let result: DecisionAnswer | DecisionFailure;
      try {
        result = await deps.decide({ state, questions }, run.controller.signal);
      } catch (err) {
        if (run.controller.signal.aborted) return;
        if (slot && urgentOnlyAsk) {
          slot.urgentAsked = true;
          slot.window = window;
        }
        log.warn("decision_failed", { moment, error: String(err) });
        return;
      }
      if (run.controller.signal.aborted) return;
      if (slot && urgentOnlyAsk) {
        slot.urgentAsked = true;
        slot.window = window;
      }
      const ms = now() - started;
      if (!active() || excludedFront() || !agentReady()) return;
      const asked = Object.keys(questions).length;

      if ("kind" in result) {
        health.noteFailure(result);
        log.warn("decision", { moment, kind: result.kind, probability: 0, tokens: 0, ms, asked });
        return;
      }
      health.noteOk();

      const picked = pickAnswer(rows, result.probabilities);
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
      const earlier = earlierOf(similar);
      if (!windowsAllowed(window, earlier)) return;
      if (finished.repeat.seen(picked.row, window, now())) return;

      const momentKind = moment as MomentKind;
      if (picked.row.timing === "break") {
        if (!canStartFamily(false)) {
          if (slot) pendingMoment = pendingMoment ?? slot;
          return;
        }
        if (held.same(picked.row.id)) return;
        if (held.get()) held.drop("replaced");
        held.hold({
          reason: picked.row,
          moment: momentKind,
          window,
          ...(earlier === undefined ? {} : { earlier }),
          pickedAt: now(),
          threadIds: waiting.map(threadKey),
        });
        return;
      }
      if (picked.row.timing !== "urgent" && !canStartFamily(false)) {
        if (slot) pendingMoment = pendingMoment ?? slot;
        return;
      }
      if (held.get()) held.drop("replaced");
      pushReason(picked.row, momentKind, window, earlier, waiting.map(threadKey));
    } catch (err) {
      if (!run.controller.signal.aborted) {
        log.warn("decision_failed", { moment, error: String(err) });
      }
    } finally {
      if (inFlight === run) {
        inFlight = null;
        if (!stopped && pendingMoment === null && pendingCue !== null) flush();
      }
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
    flush();
  }

  const runner = createIdleTickRunner({ listen: deps.listen, log, onTick });

  return {
    start(): Promise<void> {
      stopped = false;
      if (stopLull === null) stopLull = deps.lull.subscribe(() => flush());
      return runner.start();
    },
    stop(): void {
      stopped = true;
      runner.stop();
      stopLull?.();
      stopLull = null;
      clearWork();
      settle.reset();
      presence.reset();
    },
    active,
    takesOver,
    cueAskable,
    maySend,
    quiet(cue: IdleCue): void {
      if (stopped || !active()) return;
      pendingCue = cue;
      flush();
    },
    settingsChanged(): void {
      if (!active()) {
        clearWork();
        settle.reset();
        presence.reset();
        return;
      }
      if (inFlight?.withConversation && !deps.settings().sendConversation) {
        abortInFlight(true);
        flush();
        return;
      }
      held.prune();
      if (excludedFront()) {
        abortInFlight(true);
        flush();
        return;
      }
      flush();
    },
    connectionChanged(): void {
      abortInFlight(true);
    },
    onTurnSpoken(env: BusEnvelope, spokeText: boolean): void {
      finished.onTurnSpoken(env, spokeText);
    },
    activityDeleted(): void {
      lastDeletedAt = now();
      if (held.get()) held.drop("deleted");
      clearWork();
      currentWindow = null;
      settle.reset();
      finished.clear();
    },
  };
}
