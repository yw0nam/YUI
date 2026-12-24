/** One now-or-later question per batched signal group while noticing takes over. */

import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NewsCountStore } from "../../../settings/noticing/news-count-settings";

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
  getConversation: () => string[];
  promote?: (eventId: string, occurredAt: number) => void;
  now?: () => number;
  logger?: Logger;
}

export interface NewsTiming {
  onGroup(group: SignalGroup): void;
  bindPromote(promote: (eventId: string, occurredAt: number) => void): void;
  settingsChanged(): void;
  activityDeleted(): void;
  stop(): void;
}

export function createNewsTiming(deps: NewsTimingDeps): NewsTiming {
  return {
    onGroup() {
      void deps.decide({ state: {}, questions: {} });
    },
    bindPromote() {},
    settingsChanged() {},
    activityDeleted() {},
    stop() {},
  };
}
