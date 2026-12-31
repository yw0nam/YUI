/** The news timing port wired to the stores, the decision client and the front window. */

import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import { createFrontmostTracker } from "../../../io/window/frontmost-tracker";
import { type OsEventListen, subscribeOsEvent } from "../../../io/window/tauri-listen";
import { createLogger, type Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import {
  createNewsCountStore,
  type NewsCountStore,
} from "../../../settings/noticing/news-count-settings";
import {
  isNoticingActive,
  type NoticingSettingsStore,
} from "../../../settings/noticing/noticing-settings";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { createNewsTiming } from "../dispatcher/news-timing";

export interface NewsTimingPort {
  onGroup(group: SignalGroup): void;
  bindPromote(promote: (eventId: string, occurredAt: number) => void): void;
  bindUnpromote(unpromote: () => void): void;
  conditionsChanged(): void;
  connectionChanged(): void;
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
  getConversation: () => string[] | undefined;
  counts?: Pick<NewsCountStore, "record" | "count" | "clear">;
  getWindow?: () => { app: string; title: string } | null;
  now?: () => number;
  listen?: OsEventListen;
  logger?: Logger;
  register: (dispose: () => void) => void;
}

export function wireNews(deps: WireNewsDeps): NewsTimingPort {
  const log = deps.logger ?? createLogger("wire-news");
  const now = deps.now ?? Date.now;
  let getWindow = deps.getWindow;
  let stopWindow = (): void => {};
  let disposed = false;
  if (!getWindow) {
    const tracker = createFrontmostTracker();
    getWindow = () => {
      const state = tracker.get();
      if (!state || state.app === undefined) return null;
      return { app: state.app, title: state.window_title ?? "" };
    };
    void subscribeOsEvent({
      listen: deps.listen,
      onTick: tracker.onTick,
      log,
      subscribeTag: "subscribe_failed",
    }).then((off) => {
      if (!off) return;
      if (disposed) off();
      else stopWindow = off;
    });
  }
  const timing = createNewsTiming({
    decide: deps.decide,
    health: deps.health,
    counts: deps.counts ?? createNewsCountStore({ now }),
    isActive: () => isNoticingActive(deps.noticingSettings.get()),
    isEnabled: () => deps.noticingSettings.get().enabled,
    takesOver: deps.takesOver,
    isExcluded: (app) => deps.excludedAppsSettings.includes(app),
    getWindow,
    getConversation: deps.getConversation,
    conversationOn: () => deps.noticingSettings.get().sendConversation,
    now,
    logger: deps.logger,
  });
  timing.settingsChanged();
  const unsubscribeSettings = deps.noticingSettings.subscribe(() => timing.settingsChanged());
  deps.register(() => {
    disposed = true;
    unsubscribeSettings();
    stopWindow();
    timing.stop();
  });
  return {
    onGroup: (group) => timing.onGroup(group),
    bindPromote: (promote) => timing.bindPromote(promote),
    bindUnpromote: (unpromote) => timing.bindUnpromote(unpromote),
    conditionsChanged: () => timing.conditionsChanged(),
    connectionChanged: () => timing.connectionChanged(),
    activityDeleted: () => timing.activityDeleted(),
  };
}
