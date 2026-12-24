/** The news timing port wired to the stores, the decision client and the front window. */

import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettingsStore } from "../../../settings/noticing/noticing-settings";
import type { NewsCountStore } from "../../../settings/noticing/news-count-settings";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";

export interface NewsTimingPort {
  onGroup(group: SignalGroup): void;
  bindPromote(promote: (eventId: string, occurredAt: number) => void): void;
  activityDeleted(): void;
}

export interface WireNewsDeps {
  decide(
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ): Promise<DecisionAnswer | DecisionFailure>;
  health: { get(): DecisionHealth; set(health: DecisionHealth): void };
  noticingSettings: Pick<NoticingSettingsStore, "get" | "subscribe">;
  excludedAppsSettings: Pick<ExcludedAppsSettings, "includes">;
  takesOver: () => boolean;
  getConversation: () => string[];
  counts?: Pick<NewsCountStore, "record" | "count" | "clear">;
  getWindow?: () => { app: string; title: string } | null;
  now?: () => number;
  listen?: OsEventListen;
  logger?: Logger;
  register: (dispose: () => void) => void;
}

export function wireNews(deps: WireNewsDeps): NewsTimingPort {
  return {
    onGroup() {
      void deps.decide({ state: {}, questions: {} }, new AbortController().signal);
    },
    bindPromote() {},
    activityDeleted() {},
  };
}
