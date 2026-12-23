/** Wires the noticing source to the stores, decision client, activity record and main's configure command. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import { type ActivityClient, createActivityClient } from "../../../io/activity/activity-client";
import {
  createDecisionClient as createDefaultDecisionClient,
  type DecisionClient,
  type DecisionConnection,
} from "../../../io/decision/decision-client";
import { selectFetch as defaultSelectFetch } from "../../../io/http/select-fetch";
import type { ThreadsClient } from "../../../io/threads/threads-client";
import { isWaiting } from "../../../io/threads/threads-waiting";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealthSettingsStore } from "../../../settings/noticing/decision-health-settings";
import type { DecisionKeySettings } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../../settings/noticing/noticing-settings";
import type { SpeakingReasonsSettingsStore } from "../../../settings/noticing/speaking-reasons-settings";
import type { ClampedIntSettingsStore } from "../../../settings/persisted-store";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { createNoticingSource, type NoticingSource } from "../dispatcher/noticing-source";

export interface WireNoticingDeps {
  bus: Pick<{ push(env: BusEnvelope): boolean }, "push">;
  canStart: (env: BusEnvelope) => boolean;
  settings: {
    noticingSettings: Pick<NoticingSettingsStore, "get" | "subscribe">;
    decisionKeySettings: Pick<DecisionKeySettings, "get" | "subscribe">;
    decisionHealthSettings: Pick<DecisionHealthSettingsStore, "get" | "set">;
    speakingReasonsSettings: Pick<SpeakingReasonsSettingsStore, "get" | "spend">;
    excludedAppsSettings: Pick<ExcludedAppsSettings, "get" | "includes" | "subscribe">;
    presenceSettings: Pick<ClampedIntSettingsStore, "get">;
  };
  threads: Pick<ThreadsClient, "threads"> | null;
  chatHistoryStore: { entriesAfterLastBoundary(): { role: "user" | "assistant"; text: string }[] };
  getCardText?: () => { system: string; postHistory: string } | null;
  isMain: boolean;
  activity?: ActivityClient;
  selectFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  createDecisionClient?: (
    connection: DecisionConnection,
    deps: { fetch?: typeof globalThis.fetch; logger?: Logger },
  ) => Pick<DecisionClient, "decide">;
  listen?: OsEventListen;
  now?: () => number;
  logger?: Logger;
  register: (dispose: () => void) => void;
}

export function wireNoticing(deps: WireNoticingDeps): { source: NoticingSource } {
  const { settings } = deps;
  const activity = deps.activity ?? createActivityClient();
  const selectFetch = deps.selectFetch ?? defaultSelectFetch;
  const createClient = deps.createDecisionClient ?? createDefaultDecisionClient;
  const connection = (): DecisionConnection => {
    const noticing = settings.noticingSettings.get();
    return {
      provider: noticing.provider,
      address: noticing.address[noticing.provider],
      key: settings.decisionKeySettings.get()[noticing.provider],
    };
  };
  const connectionSignature = (): string => {
    const value = connection();
    return `${value.provider}\n${value.address ?? ""}\n${value.key}`;
  };
  const source = createNoticingSource({
    bus: deps.bus,
    canStart: deps.canStart,
    decide: async (input, signal) => {
      const fetch = await selectFetch();
      return createClient(connection(), { fetch, logger: deps.logger }).decide(input, signal);
    },
    now: deps.now,
    listen: deps.listen,
    settings: () => settings.noticingSettings.get(),
    reasons: () => settings.speakingReasonsSettings.get(),
    health: {
      get: () => settings.decisionHealthSettings.get(),
      set: (health) => settings.decisionHealthSettings.set(health),
    },
    isExcluded: (app) => settings.excludedAppsSettings.includes(app),
    presentMaxIdleMs: () => settings.presenceSettings.get().value,
    recent: (minutes) => activity.recent(minutes),
    similar: (title) => activity.similar(title),
    getWaitingThreadTitles: () =>
      deps.threads === null
        ? []
        : deps.threads
            .threads()
            .filter(isWaiting)
            .map((thread) => thread.title),
    getCardText: () => deps.getCardText?.()?.system ?? "",
    getConversation: () =>
      deps.chatHistoryStore.entriesAfterLastBoundary().map(({ role, text }) => ({ role, text })),
    getSpokenLine: () => {
      const entries = deps.chatHistoryStore.entriesAfterLastBoundary();
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i]!;
        if (entry.role === "assistant") return entry.text;
      }
      return undefined;
    },
    spendReason: (id) => settings.speakingReasonsSettings.spend(id),
    logger: deps.logger,
  });

  let lastSwitch = { enabled: false, paused: false };
  const configureActivity = (): void => {
    if (!deps.isMain) return;
    const noticing = settings.noticingSettings.get();
    void activity.configure({
      enabled: noticing.enabled,
      paused: noticing.paused,
      excluded: settings.excludedAppsSettings.get(),
    });
  };
  if (deps.isMain) {
    const noticing = settings.noticingSettings.get();
    lastSwitch = { enabled: noticing.enabled, paused: noticing.paused };
    configureActivity();
  }
  let lastConnection = connectionSignature();
  const checkConnection = (): void => {
    const nextConnection = connectionSignature();
    if (nextConnection === lastConnection) return;
    lastConnection = nextConnection;
    source.connectionChanged();
  };
  const unsubscribeNoticing = settings.noticingSettings.subscribe(() => {
    const noticing = settings.noticingSettings.get();
    if (noticing.enabled !== lastSwitch.enabled || noticing.paused !== lastSwitch.paused) {
      lastSwitch = { enabled: noticing.enabled, paused: noticing.paused };
      configureActivity();
    }
    checkConnection();
    source.settingsChanged();
  });
  const unsubscribeExcluded = settings.excludedAppsSettings.subscribe(() => {
    configureActivity();
    source.settingsChanged();
  });
  const unsubscribeKeys = settings.decisionKeySettings.subscribe(checkConnection);
  const unsubscribeDeleted = activity.onDeleted(() => source.activityDeleted());
  deps.register(() => {
    unsubscribeNoticing();
    unsubscribeExcluded();
    unsubscribeKeys();
    unsubscribeDeleted();
    source.stop();
  });
  void source.start();
  return { source };
}
