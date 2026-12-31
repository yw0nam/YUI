/** One now-or-later question per batched signal group while noticing takes over. */

import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import { createLogger, type Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NewsCountStore } from "../../../settings/noticing/news-count-settings";
import { createNoticingHealth } from "./decision-health";

const NOW_BAR = 0.5;
const QUESTION = {
  now: {
    instructions: "Must the user know this news right now, stopping what they are doing?",
    criteria: {
      true: "Knowing it a few minutes late makes loss or damage grow, someone is waiting for an answer now, or the user asked to be told at once.",
      false:
        "It can be told with other news when the work pauses. It is advertising, progress, or a notice that has come often before.",
    },
  },
};

export interface NewsTimingDeps {
  decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure>;
  health: { get(): DecisionHealth; set(health: DecisionHealth): void };
  counts: Pick<NewsCountStore, "record" | "count" | "clear">;
  isActive: () => boolean;
  isEnabled: () => boolean;
  takesOver: () => boolean;
  isExcluded: (app: string | null | undefined) => boolean;
  getWindow: () => { app: string; title: string } | null;
  getConversation: () => string[] | undefined;
  /** Whether the conversation switch is on. */
  conversationOn: () => boolean;
  promote?: (eventId: string, occurredAt: number) => void;
  unpromote?: () => void;
  now?: () => number;
  logger?: Logger;
}

export interface NewsTiming {
  onGroup(group: SignalGroup): void;
  bindPromote(promote: (eventId: string, occurredAt: number) => void): void;
  bindUnpromote(unpromote: () => void): void;
  /** Drops promotion when noticing no longer may ask. */
  conditionsChanged(): void;
  /** Aborts and forgets the request in flight on a connection change. */
  connectionChanged(): void;
  settingsChanged(): void;
  activityDeleted(): void;
  stop(): void;
}

const groupKey = (group: SignalGroup): string =>
  `${group.plugin ?? ""}\u0000${group.envelope.event_id}`;
const occurrenceKey = (group: SignalGroup): string =>
  `${groupKey(group)}\u0000${group.envelope.occurred_at}`;

export function createNewsTiming(deps: NewsTimingDeps): NewsTiming {
  const log = deps.logger ?? createLogger("news-timing");
  const now = deps.now ?? Date.now;
  const health = createNoticingHealth({ get: deps.health.get, set: deps.health.set, now });
  let promote = deps.promote ?? (() => {});
  let unpromote = deps.unpromote ?? (() => {});
  let stopped = false;
  let inFlight: {
    controller: AbortController;
    group: SignalGroup;
    withConversation: boolean;
  } | null = null;
  let pumping = false;
  let recordChain: Promise<void> = Promise.resolve();
  const queue: SignalGroup[] = [];
  const asked = new Set<string>();

  const canAsk = (): boolean => !stopped && deps.isActive() && deps.takesOver() && health.canAsk();

  function demoteIfCannotAsk(): void {
    if (!canAsk()) unpromote();
  }

  function forget(): void {
    inFlight?.controller.abort();
    inFlight = null;
    queue.splice(0, queue.length);
    asked.clear();
  }

  function record(group: SignalGroup): void {
    const label = group.envelope.label;
    if (typeof label !== "string") return;
    const { source, occurred_at: occurredAt } = group.envelope;
    recordChain = recordChain
      .then(() => deps.counts.record(source, label, occurredAt))
      .catch((err) => log.debug("news_count_failed", { degrade: true, error: String(err) }));
  }

  async function ask(group: SignalGroup): Promise<void> {
    const controller = new AbortController();
    const current = { controller, group, withConversation: false };
    inFlight = current;
    const { source, event_id: eventId, occurred_at: occurredAt } = group.envelope;
    const label = group.envelope.label ?? "";
    try {
      await recordChain;
      if (controller.signal.aborted || !canAsk()) return;
      const count = await deps.counts.count(source, label, occurredAt);
      if (controller.signal.aborted || !canAsk()) return;
      const window = deps.getWindow();
      const conversation = deps.getConversation();
      current.withConversation = conversation !== undefined;
      const state = {
        message: { from: source, title: label, times_same_notice_came_in_7_days: count },
        ...(window !== null && !deps.isExcluded(window.app)
          ? { window_now: { app: window.app, title: window.title } }
          : {}),
        ...(conversation === undefined ? {} : { recent_conversation: conversation }),
      };
      let result: DecisionAnswer | DecisionFailure;
      try {
        result = await deps.decide({ state, questions: QUESTION }, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        log.warn("decision_failed", { error: String(err) });
        return;
      }
      if (controller.signal.aborted || !canAsk()) return;
      if ("kind" in result) {
        health.noteFailure(result);
        demoteIfCannotAsk();
        return;
      }
      health.noteOk();
      const value = result.probabilities.now;
      const probability = typeof value === "number" ? value : 0;
      const promoteNow = typeof value === "number" && value >= NOW_BAR;
      log.warn("news_timing", { probability, now: promoteNow });
      if (promoteNow) promote(eventId, occurredAt);
    } catch (err) {
      if (!controller.signal.aborted) {
        log.debug("news_ask_failed", { degrade: true, error: String(err) });
      }
    } finally {
      if (inFlight === current) inFlight = null;
    }
  }

  async function pump(): Promise<void> {
    if (pumping || stopped) return;
    pumping = true;
    try {
      while (queue.length > 0) {
        if (!canAsk()) return;
        const group = queue.shift()!;
        const key = occurrenceKey(group);
        if (asked.has(key)) continue;
        asked.add(key);
        await ask(group);
      }
    } finally {
      pumping = false;
    }
  }

  return {
    onGroup(group) {
      if (stopped || !deps.isActive()) return;
      if (group.envelope.delivery !== "batched" || group.envelope.interruption_level !== undefined)
        return;
      const label = group.envelope.label;
      if (typeof label !== "string" || label.trim() === "") return;
      record(group);
      if (!canAsk()) return;
      if (asked.has(occurrenceKey(group))) return;
      const key = groupKey(group);
      const at = queue.findIndex((queued) => groupKey(queued) === key);
      if (at >= 0) queue[at] = group;
      else queue.push(group);
      void pump();
    },
    bindPromote(next) {
      promote = next;
    },
    bindUnpromote(next) {
      unpromote = next;
    },
    conditionsChanged() {
      demoteIfCannotAsk();
    },
    connectionChanged() {
      forget();
    },
    settingsChanged() {
      if (!deps.isActive()) forget();
      else if (inFlight?.withConversation && !deps.conversationOn()) {
        const current = inFlight;
        inFlight = null;
        current.controller.abort();
        const key = occurrenceKey(current.group);
        asked.delete(key);
        if (!queue.some((group) => occurrenceKey(group) === key)) queue.unshift(current.group);
        if (!pumping) void pump();
      }
      if (!deps.isEnabled()) deps.counts.clear();
      demoteIfCannotAsk();
    },
    activityDeleted() {
      forget();
      deps.counts.clear();
    },
    stop() {
      stopped = true;
      forget();
    },
  };
}
