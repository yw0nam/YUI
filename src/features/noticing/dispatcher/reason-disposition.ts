/** Sending a noticed trigger, and what a picked reason does next: checked again, held, sent or dropped. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityEntry } from "../../../io/activity/activity-client";
import type { DecisionAnswer } from "../../../io/decision/decision-client";
import type { Logger } from "../../../logger";
import { localDay } from "../../../settings/local-day";
import {
  type SpeakingReason,
  type SpeakingReasonsSettings,
  sameReason,
} from "../../../settings/noticing/speaking-reasons-settings";
import { threadKey, type WaitingThread } from "./finished-turn";
import type { createHeldReason, HeldReason } from "./held-reason";
import type { ReasonAsk, ReasonRows } from "./moment-slots";
import type { MomentKind, WindowNow } from "./moments";
import type { RepeatGuard } from "./no-repeat";
import { askableRows, closestAnswer, pickAnswer } from "./reason-pick";
import { appliesQuestionId, buildReasonQuestions } from "./reason-questions";
import type { WindowPicture } from "./window-picture";

type Earlier = NonNullable<HeldReason["earlier"]>;

export type DispositionOutcome = "requeue" | "held" | "sent" | "dropped";
type HeldController = ReturnType<typeof createHeldReason>;

function earlierOf(similar: readonly ActivityEntry[]): Earlier | undefined {
  const entry = similar.find((item) => item.type === "app_change");
  if (!entry) return undefined;
  return { app: entry.app ?? "", title: entry.title ?? "", day: localDay(entry.ts) };
}

export function createReasonDisposition(deps: {
  now: () => number;
  log: Logger;
  isExcluded: (app: string | null | undefined) => boolean;
  repeat: RepeatGuard;
  reasons: () => SpeakingReasonsSettings;
  waiting: () => WaitingThread[];
  canStartNormal: () => boolean;
  push: (env: BusEnvelope) => boolean;
  keepPicture: (seqId: number, picture: WindowPicture) => void;
  finished: { rememberMissed(ts: number, reason: string, threadKeys: readonly string[]): void };
}) {
  const restLogged = new Map<string, string>();
  const windowsAllowed = (window: WindowNow, earlier?: Earlier): boolean => {
    const windows = [window, ...(earlier === undefined ? [] : [earlier])];
    return windows.every((item) => !deps.isExcluded(item.app));
  };

  function push(
    reason: SpeakingReason,
    moment: MomentKind,
    window: WindowNow,
    earlier: Earlier | undefined,
    threadKeys?: readonly string[],
    picture?: WindowPicture,
  ): boolean {
    if (!windowsAllowed(window, earlier)) return false;
    if (deps.repeat.seen(reason, window, deps.now())) return false;
    const ts = deps.now();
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
    if (reason.id === "missed") deps.finished.rememberMissed(ts, reason.id, threadKeys ?? []);
    const accepted = deps.push(env);
    if (accepted && picture !== undefined && env.seq_id !== undefined) {
      deps.keepPicture(env.seq_id, picture);
    }
    return true;
  }

  function inputRows(rows: ReasonRows): readonly SpeakingReason[] {
    const entries = deps.reasons().entries;
    return rows === "rest" ? entries.filter((row) => row.timing !== "urgent") : entries;
  }

  function askableRowsFor(rows: ReasonRows, window: WindowNow | null): readonly SpeakingReason[] {
    return askableRows({
      rows: inputRows(rows),
      today: localDay(deps.now()),
      window: window ?? { app: "", title: "" },
      now: deps.now(),
      repeat: deps.repeat,
      waitingThreadTitles: deps.waiting().map((thread) => thread.title),
      urgentOnly: rows === "urgent",
    }).rows;
  }

  function logResting(resting: readonly SpeakingReason[]): void {
    const day = localDay(deps.now());
    for (const row of resting) {
      if (restLogged.get(row.id) === day) continue;
      restLogged.set(row.id, day);
      deps.log.warn("reason_rested", { reason: row.id });
    }
  }

  return {
    windowsAllowed,
    push,
    askable(rows: ReasonRows, window: WindowNow | null): boolean {
      return askableRowsFor(rows, window).length > 0;
    },
    prepare(ask: ReasonAsk, window: WindowNow, threadTitles: string[]) {
      const askable = askableRows({
        rows: inputRows(ask.rows),
        today: localDay(deps.now()),
        window,
        now: deps.now(),
        repeat: deps.repeat,
        waitingThreadTitles: threadTitles,
        urgentOnly: ask.rows === "urgent",
      });
      logResting(askable.resting);
      if (askable.rows.length === 0) return null;
      return {
        questions: buildReasonQuestions(askable.rows),
        imageQuestions: askable.rows.map((row) => appliesQuestionId(row.id)),
        data: { rows: askable.rows, waiting: deps.waiting() },
      };
    },
    finish(input: {
      ask: ReasonAsk;
      outcome: {
        answer: DecisionAnswer;
        ms: number;
        asked: number;
        context: { window: WindowNow; similar: readonly ActivityEntry[] };
        data: { rows: readonly SpeakingReason[]; waiting: readonly WaitingThread[] };
        picture?: WindowPicture;
      };
      currentWindow: WindowNow | null;
      held: HeldController;
    }): DispositionOutcome {
      const { ask, outcome, currentWindow, held } = input;
      const picked = pickAnswer(outcome.data.rows, outcome.answer.probabilities);
      deps.log.warn("decision", {
        moment: ask.moment,
        reason: picked?.row.id ?? "none",
        probability: picked?.probability ?? 0,
        ...(picked ? {} : closestAnswer(outcome.data.rows, outcome.answer.probabilities)),
        tokens: outcome.answer.inputTokens,
        ms: outcome.ms,
        asked: outcome.asked,
      });
      if (!picked) return "dropped";
      const current = deps.reasons().entries.find((row) => row.id === picked.row.id);
      if (!current?.enabled || !sameReason(current, picked.row)) return "dropped";
      const { window, similar } = outcome.context;
      if (currentWindow !== null && currentWindow.app !== window.app) return "dropped";
      const earlier = earlierOf(similar);
      if (!windowsAllowed(window, earlier)) return "dropped";
      if (deps.repeat.seen(current, window, deps.now())) return "dropped";
      if (current.timing === "break") {
        if (!deps.canStartNormal()) return "requeue";
        if (held.same(current.id)) return "dropped";
        if (held.get()) held.drop("replaced");
        held.hold({
          reason: current,
          moment: ask.moment,
          window,
          ...(earlier === undefined ? {} : { earlier }),
          pickedAt: deps.now(),
          threadIds: outcome.data.waiting.map(threadKey),
        });
        return "held";
      }
      if (current.timing !== "urgent" && !deps.canStartNormal()) return "requeue";
      if (held.get()) held.drop("replaced");
      return push(
        current,
        ask.moment,
        window,
        earlier,
        outcome.data.waiting.map(threadKey),
        outcome.picture,
      )
        ? "sent"
        : "dropped";
    },
  };
}
