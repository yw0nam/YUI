/** Whether noticing is active or takes over, and the source that asks the decision model for a speaking reason. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { createIdleTickRunner, type IdleTick } from "../../../dispatcher/sources/idle-tick-runner";
import { createLogger } from "../../../logger";
import { isNoticingActive, isWindowImageOn } from "../../../settings/noticing/noticing-settings";
import { noticingTakesOver } from "../../../settings/noticing/noticing-takes-over";
import type { SpeakingReason } from "../../../settings/noticing/speaking-reasons-settings";
import { createDecisionAsking } from "./decision-asking";
import { createNoticingHealth } from "./decision-health";
import {
  createFinishedTurn,
  earlierOfPayload,
  type WaitingThread,
  windowOfPayload,
} from "./finished-turn";
import { createHeldReason } from "./held-reason";
import { CUE_BAR, CUE_ID, CUE_QUESTIONS, cueEnvelope } from "./idle-cue";
import { type Ask, createMomentSlots, type MomentAsk } from "./moment-slots";
import {
  createPresenceTracker,
  createSettleDetector,
  type IdleCue,
  type WindowNow,
} from "./moments";
import type { NoticingInFlight, NoticingSource, NoticingSourceDeps } from "./noticing-source-types";
import { createReasonDisposition } from "./reason-disposition";
import { createWindowPicture } from "./window-picture";

export type { WaitingThread } from "./finished-turn";
export type { NoticingSource, NoticingSourceDeps } from "./noticing-source-types";

export function createNoticingSource(deps: NoticingSourceDeps): NoticingSource {
  const now = deps.now ?? Date.now;
  const log = deps.logger ?? createLogger("noticing-source");
  const health = createNoticingHealth({ get: deps.health.get, set: deps.health.set, now });
  const pictures = createWindowPicture({
    capture: deps.capture,
    now,
    pictureIntervalMs: () => deps.timing().picture_interval_ms,
    log,
  });
  const settle = createSettleDetector(() => deps.timing().settle_ms);
  const presence = createPresenceTracker(() => deps.timing().away_ms);
  const finished = createFinishedTurn({
    now,
    log,
    reasons: () => deps.reasons(),
    currentWindow: () => currentWindow,
    ...(deps.spendReason === undefined ? {} : { spendReason: deps.spendReason }),
  });
  let currentWindow: WindowNow | null = null;
  let lastFrontApp: string | null = null;
  let lastDeletedAt: number | null = null;
  let inFlight: NoticingInFlight | null = null;
  let stopped = false;
  let stopLull: (() => void) | null = null;
  const active = (): boolean => isNoticingActive(deps.settings());
  const agentReady = (): boolean => deps.agentConnected();
  const excludedFront = (): boolean => deps.isExcluded(lastFrontApp);
  const canAsk = (): boolean => health.canAsk();
  const waitingNow = (): WaitingThread[] => finished.waiting(deps.getWaitingThreadTitles());
  function canStartFamily(urgent: boolean): boolean {
    return deps.canStart({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: now(),
      payload: urgent ? { urgent: true } : {},
    });
  }
  const disposition = createReasonDisposition({
    now,
    log,
    isExcluded: deps.isExcluded,
    waiting: waitingNow,
    repeat: finished.repeat,
    reasons: () => deps.reasons(),
    canStartNormal: () => canStartFamily(false),
    push: (env) => deps.bus.push(env),
    keepPicture: (seqId, picture) => pictures.keep(seqId, picture),
    finished,
  });

  const held = createHeldReason({
    now,
    breakWaitMs: () => deps.timing().break_wait_ms,
    lull: deps.lull,
    isExcluded: deps.isExcluded,
    row: (id) => deps.reasons().entries.find((row) => row.id === id),
    canStart: () => canStartFamily(false),
    push: (entry) => {
      disposition.push(entry.reason, entry.moment, entry.window, entry.earlier, entry.threadIds);
    },
    drop: (entry, why) => {
      log.warn("reason_ended", { reason: entry.reason.id, outcome: "dropped", why });
    },
  });

  const slots = createMomentSlots({
    canStart: { urgent: () => canStartFamily(true), normal: () => canStartFamily(false) },
    window: () => currentWindow,
    askable: (rows) => disposition.askable(rows, currentWindow),
  });

  const takesOver = (): boolean =>
    noticingTakesOver({
      settings: deps.settings(),
      health: deps.health.get(),
      agentConnected: deps.agentConnected(),
      reasons: deps.reasons().entries,
      now: now(),
    });
  const cueAskable = (): boolean => active() && agentReady() && canAsk();

  function maySend(env: BusEnvelope): boolean {
    if (env.source !== "noticing") return true;
    if (!active() || !agentReady()) return false;
    if (lastDeletedAt !== null && env.ts <= lastDeletedAt) return false;
    const window = windowOfPayload(env.payload?.window);
    const earlier = earlierOfPayload(env.payload?.earlier);
    return window === null || disposition.windowsAllowed(window, earlier ?? undefined);
  }

  function abortInFlight(requeue: boolean): void {
    const current = inFlight;
    if (!current) return;
    inFlight = null;
    current.controller.abort();
    if (requeue) slots.requeue(current.ask);
  }

  function clearWork(): void {
    abortInFlight(false);
    slots.clear();
    held.clear();
  }

  function flush(): void {
    if (stopped || !active()) return;
    held.expire();
    held.prune();
    if (excludedFront() || !agentReady() || inFlight) return;
    if (held.get()) {
      const outcome = held.release();
      if (outcome === "pushed") return;
    }
    if (!canAsk()) return;
    const ask = slots.next();
    if (ask) void run(ask);
  }

  const asking = createDecisionAsking({
    ...deps,
    log,
    now,
    health,
    getWaitingTitles: () => waitingNow().map((thread) => thread.title),
    canSend: () => active() && agentReady() && !excludedFront(),
    isWindowImageOn: () => isWindowImageOn(deps.settings()),
    isSettled: (window) => settle.isSettled(window),
    takePicture: (window) => pictures.take(window),
  });
  async function askCue(cue: IdleCue, current: NoticingInFlight): Promise<void> {
    const outcome = await asking.ask({
      moment: "quiet",
      window: currentWindow,
      signal: current.controller.signal,
      onConversation: (on) => {
        if (inFlight === current) current.withConversation = on;
      },
      prepare: () => ({ questions: CUE_QUESTIONS, data: undefined }),
    });
    if (outcome.kind !== "answered") return;
    const probability = outcome.answer.probabilities[CUE_ID] ?? 0;
    const send = probability >= CUE_BAR && active() && agentReady() && !excludedFront();
    log.warn("decision", {
      moment: "quiet",
      reason: send ? "welcome" : "none",
      probability,
      tokens: outcome.answer.inputTokens,
      ms: outcome.ms,
      asked: outcome.asked,
    });
    if (send) deps.bus.push(cueEnvelope(cue, now()));
  }
  async function askReasons(ask: MomentAsk, current: NoticingInFlight): Promise<void> {
    const outcome = await asking.ask<{ rows: SpeakingReason[]; waiting: WaitingThread[] }>({
      moment: ask.moment,
      window: ask.window,
      signal: current.controller.signal,
      onConversation: (on) => {
        if (inFlight === current) current.withConversation = on;
      },
      onPicture: (on) => {
        if (inFlight === current) current.withPicture = on;
      },
      prepare: ({ window, threadTitles }) => disposition.prepare(ask, window, threadTitles),
    });
    if (outcome.kind === "aborted" || outcome.kind === "skipped") return;
    if (outcome.kind === "failed" || outcome.kind === "ignored") {
      slots.answered(ask, outcome.window);
      return;
    }
    slots.answered(ask, outcome.context.window);
    if (outcome.picture) pictures.read(outcome.picture);
    if (disposition.finish({ ask, outcome, currentWindow, held }) === "requeue") {
      slots.requeue(ask);
    }
  }
  async function run(ask: Ask): Promise<void> {
    const current: NoticingInFlight = {
      controller: new AbortController(),
      ask,
      withConversation: false,
      withPicture: false,
    };
    inFlight = current;
    try {
      if (ask.kind === "cue") await askCue(ask.cue, current);
      else await askReasons(ask, current);
    } finally {
      if (inFlight === current) {
        inFlight = null;
        if (!stopped && !slots.hasPendingMoment() && slots.hasPendingCue()) flush();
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
    if (!present) settle.reset();
    else if (settle.observe(ts, currentWindow)) {
      slots.note("settle");
      flush();
    }
    if (cameBack) {
      slots.note("came_back");
      flush();
    }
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
      pictures.drop();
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
      slots.quiet(cue);
      flush();
    },
    settingsChanged(): void {
      pictures.drop();
      if (!active()) {
        clearWork();
        settle.reset();
        presence.reset();
        return;
      }
      if (inFlight?.withPicture && !isWindowImageOn(deps.settings())) {
        abortInFlight(true);
        flush();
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
      pictures.drop();
      abortInFlight(true);
    },
    onTurnSpoken(env: BusEnvelope, spokeText: boolean): void {
      finished.onTurnSpoken(env, spokeText);
    },
    activityDeleted(): void {
      lastDeletedAt = now();
      pictures.forget();
      if (held.get()) held.drop("deleted");
      clearWork();
      currentWindow = null;
      settle.reset();
      finished.clear();
    },
    pictureFor: (seqId) => pictures.pictureFor(seqId),
    get lastPicture() {
      return pictures.lastPicture;
    },
    subscribeLastPicture: pictures.subscribe,
  };
}
