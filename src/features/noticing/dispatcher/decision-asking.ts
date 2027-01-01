/** One decision-model request: record reads, exclusions, state, decide, health and failure lines. */

import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { Logger } from "../../../logger";
import type { NoticingHealth } from "./decision-health";
import { buildDecisionState, RECENT_WINDOW_MINUTES } from "./decision-state";
import { keepIncluded } from "./exclude";
import type { MomentKind, WindowNow } from "./moments";
import type { WindowPicture } from "./window-picture";

export type AskingMoment = MomentKind | "quiet";

export interface DecisionAskingDeps {
  now: () => number;
  log: Logger;
  recent: (minutes: number) => Promise<ActivityEntry[]>;
  similar: (title: string) => Promise<ActivityEntry[]>;
  facts: (app: string, title: string) => Promise<ActivityFacts>;
  isExcluded: (app: string | null | undefined) => boolean;
  getWaitingTitles: () => string[];
  getConversation: () => string[] | undefined;
  getCardText: () => string;
  decide: (
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ) => Promise<DecisionAnswer | DecisionFailure>;
  health: Pick<NoticingHealth, "canAsk" | "noteOk" | "noteFailure">;
  /** Noticing is active, her agent is connected and the front app is not excluded. */
  canSend: () => boolean;
  /** Noticing is active and the window-picture switch is on. */
  isWindowImageOn: () => boolean;
  /** Whether this window is the one the settle detector reported and still has in front. */
  isSettled: (window: WindowNow) => boolean;
  takePicture: (window: WindowNow) => Promise<WindowPicture | null>;
}

export interface DecisionContext {
  window: WindowNow;
  recent: ActivityEntry[];
  similar: ActivityEntry[];
}

export interface Prepared<Extra> {
  questions: Record<string, string>;
  /** The question ids that need the window picture. */
  imageQuestions?: readonly string[];
  data: Extra;
}

export type DecisionOutcome<Extra> =
  | { kind: "skipped" }
  | { kind: "aborted" }
  | { kind: "ignored"; window?: WindowNow }
  | { kind: "failed"; window?: WindowNow }
  | {
      kind: "answered";
      answer: DecisionAnswer;
      ms: number;
      asked: number;
      context: DecisionContext;
      data: Extra;
      /** The picture the model read with the state. */
      picture?: WindowPicture;
    };

function lastWindowOf(entries: readonly ActivityEntry[]): WindowNow | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.type === "app_change" && entry.app !== null) {
      return { app: entry.app, title: entry.title ?? "" };
    }
  }
  return null;
}

export function createDecisionAsking(deps: DecisionAskingDeps) {
  return {
    async ask<Extra>(request: {
      moment: AskingMoment;
      /** The window in front when the ask was taken; null lets the record name one. */
      window: WindowNow | null;
      signal: AbortSignal;
      onConversation: (withConversation: boolean) => void;
      /** The request is taking or carrying a picture; false when the capture gave none. */
      onPicture?: (withPicture: boolean) => void;
      prepare: (input: {
        window: WindowNow;
        recent: ActivityEntry[];
        similar: ActivityEntry[];
        threadTitles: string[];
      }) => Prepared<Extra> | null;
    }): Promise<DecisionOutcome<Extra>> {
      let askedWindow: WindowNow | undefined;
      try {
        const rawRecent = await deps.recent(RECENT_WINDOW_MINUTES);
        if (request.signal.aborted) return { kind: "aborted" };
        const recentNow = keepIncluded(rawRecent, (entry) => entry.app, deps.isExcluded);
        const window = request.window ?? lastWindowOf(recentNow);
        if (!window) return { kind: "skipped" };
        askedWindow = window;
        if (keepIncluded([window], (item) => item.app, deps.isExcluded).length !== 1) {
          return { kind: "skipped" };
        }
        const rawSimilar = window.title === "" ? [] : await deps.similar(window.title);
        if (request.signal.aborted) return { kind: "aborted" };
        const facts = await deps.facts(window.app, window.title);
        if (request.signal.aborted) return { kind: "aborted" };

        const recent = keepIncluded(recentNow, (entry) => entry.app, deps.isExcluded);
        const similar = keepIncluded(rawSimilar, (entry) => entry.app, deps.isExcluded);
        if (!deps.canSend() || !deps.health.canAsk()) return { kind: "skipped" };

        const threadTitles = deps.getWaitingTitles();
        const prepared = request.prepare({ window, recent, similar, threadTitles });
        if (!prepared) return { kind: "skipped" };
        let picture: WindowPicture | null = null;
        if (request.moment === "settle" && deps.isWindowImageOn() && deps.isSettled(window)) {
          request.onPicture?.(true);
          picture = await deps.takePicture(window);
          if (request.signal.aborted) return { kind: "aborted" };
          if (!deps.canSend()) return { kind: "skipped" };
          if (picture === null) request.onPicture?.(false);
        }
        const conversation = deps.getConversation();
        request.onConversation(conversation !== undefined);
        const state = buildDecisionState({
          now: deps.now(),
          window,
          recent,
          similar,
          threadTitles,
          card: deps.getCardText(),
          facts,
          ...(conversation === undefined ? {} : { conversation }),
        });
        const started = deps.now();
        let result: DecisionAnswer | DecisionFailure;
        try {
          result = await deps.decide(
            {
              state,
              questions: prepared.questions,
              ...(picture === null
                ? {}
                : {
                    image: {
                      url: picture.small,
                      questions: prepared.imageQuestions ?? [],
                    },
                  }),
            },
            request.signal,
          );
        } catch (err) {
          if (request.signal.aborted) return { kind: "aborted" };
          deps.log.warn("decision_failed", { moment: request.moment, error: String(err) });
          return { kind: "failed", window: askedWindow };
        }
        if (request.signal.aborted) return { kind: "aborted" };
        const ms = deps.now() - started;
        if (!deps.canSend()) return { kind: "ignored", window: askedWindow };
        const asked = Object.keys(prepared.questions).length;
        if ("kind" in result) {
          deps.health.noteFailure(result);
          deps.log.warn("decision", {
            moment: request.moment,
            kind: result.kind,
            probability: 0,
            tokens: 0,
            ms,
            asked,
          });
          return { kind: "failed", window: askedWindow };
        }
        deps.health.noteOk();
        return {
          kind: "answered",
          answer: result,
          ms,
          asked,
          context: { window, recent, similar },
          data: prepared.data,
          ...(picture !== null && result.imageRead === true ? { picture } : {}),
        };
      } catch (err) {
        if (request.signal.aborted) return { kind: "aborted" };
        deps.log.warn("decision_failed", { moment: request.moment, error: String(err) });
        return { kind: "failed", window: askedWindow };
      }
    },
  };
}
