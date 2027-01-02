/** Wires the noticing source to the stores, decision client, activity record and main's configure command. */

import type { SignalGroup } from "../../../contract";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { Lull } from "../../../dispatcher/core/lull";
import { type ActivityClient, createActivityClient } from "../../../io/activity/activity-client";
import type { ChatHistoryEntry } from "../../../io/chat/conversation/chat-history-store";
import {
  createDecisionClient as createDefaultDecisionClient,
  type DecisionClient,
  type DecisionConnection,
} from "../../../io/decision/decision-client";
import { selectFetch as defaultSelectFetch } from "../../../io/http/select-fetch";
import type { ThreadsClient } from "../../../io/threads/threads-client";
import type { ScreenCapturer } from "../../../io/window/capture/screen-source-provider";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealthSettingsStore } from "../../../settings/noticing/decision-health-settings";
import type { DecisionKeySettings } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../../settings/noticing/noticing-settings";
import {
  type NoticingTimingSettingsStore,
  noticingTiming,
} from "../../../settings/noticing/noticing-timing-settings";
import type { SpeakingReasonsSettingsStore } from "../../../settings/noticing/speaking-reasons-settings";
import type { ClampedIntSettingsStore } from "../../../settings/persisted-store";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { createNoticingSource, type NoticingSource } from "../dispatcher/noticing-source";
import { wireActivityConfigure } from "./activity-configure";
import { createConversationReader } from "./conversation";
import { waitingThreads } from "./waiting-threads";
import { type NewsTimingPort, wireNews } from "./wire-news";

export type WiredNoticingSource = NoticingSource & { newsTiming: NewsTimingPort };

export interface WireNoticingDeps {
  bus: Pick<{ push(env: BusEnvelope): boolean }, "push">;
  canStart: (env: BusEnvelope) => boolean;
  /** Withdraws the waiting candidates that match. */
  withdrawWaiting: (matches: (env: BusEnvelope) => boolean) => void;
  settings: {
    noticingSettings: Pick<NoticingSettingsStore, "get" | "subscribe">;
    noticingTimingSettings: Pick<NoticingTimingSettingsStore, "get">;
    decisionKeySettings: Pick<DecisionKeySettings, "get" | "subscribe">;
    decisionHealthSettings: Pick<DecisionHealthSettingsStore, "get" | "set" | "subscribe">;
    speakingReasonsSettings: Pick<SpeakingReasonsSettingsStore, "get" | "spend" | "subscribe">;
    excludedAppsSettings: Pick<ExcludedAppsSettings, "get" | "includes" | "subscribe">;
    presenceSettings: Pick<ClampedIntSettingsStore, "get">;
  };
  threads: Pick<ThreadsClient, "threads"> | null;
  chatHistory: { entriesAfterLastBoundary(): ChatHistoryEntry[] };
  getConversationName: () => string;
  /** The groups still buffered in the signal source. */
  signalsBuffered?: () => readonly SignalGroup[];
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
  lull: Pick<Lull, "isInLull" | "subscribe">;
  agentConnected: () => boolean;
  screenCapturer: Pick<ScreenCapturer, "capture">;
  subscribeAgentConnected?: (cb: () => void) => () => void;
  register: (dispose: () => void) => void;
}

export function wireNoticing(deps: WireNoticingDeps): { source: WiredNoticingSource } {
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
  const getConversation = createConversationReader({
    history: deps.chatHistory,
    name: deps.getConversationName,
    enabled: () => settings.noticingSettings.get().sendConversation,
  });
  const timing = () => noticingTiming(settings.noticingTimingSettings.get());
  const decide: Parameters<typeof createNoticingSource>[0]["decide"] = async (input, signal) => {
    const fetch = await selectFetch();
    return createClient(connection(), {
      fetch,
      logger: deps.logger,
      timeoutMs: timing().response_timeout_ms,
    }).decide(input, signal);
  };
  const source = createNoticingSource({
    bus: deps.bus,
    canStart: deps.canStart,
    decide,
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
    facts: (app, title) => activity.facts(app, title),
    getWaitingThreadTitles: () => waitingThreads(deps.threads, deps.signalsBuffered?.() ?? []),
    getConversation,
    getCardText: () => deps.getCardText?.()?.system ?? "",
    spendReason: (id) => settings.speakingReasonsSettings.spend(id),
    logger: deps.logger,
    lull: deps.lull,
    agentConnected: deps.agentConnected,
    capture: () => deps.screenCapturer.capture({ kind: "front_window" }),
    timing,
  });

  const newsTiming = wireNews({
    decide,
    health: {
      get: () => settings.decisionHealthSettings.get(),
      set: (health) => settings.decisionHealthSettings.set(health),
    },
    noticingSettings: settings.noticingSettings,
    excludedAppsSettings: settings.excludedAppsSettings,
    takesOver: () => source.takesOver(),
    getConversation,
    now: deps.now,
    listen: deps.listen,
    logger: deps.logger,
    register: deps.register,
  });

  wireActivityConfigure({
    isMain: deps.isMain,
    activity,
    noticingSettings: settings.noticingSettings,
    excludedAppsSettings: settings.excludedAppsSettings,
    register: deps.register,
  });
  let lastConnection = connectionSignature();
  const checkConnection = (): void => {
    const nextConnection = connectionSignature();
    if (nextConnection === lastConnection) return;
    lastConnection = nextConnection;
    source.connectionChanged();
    newsTiming.connectionChanged();
  };
  const withdrawUnsendable = (): void => {
    deps.withdrawWaiting((env) => env.source === "noticing" && !source.maySend(env));
  };
  const unsubscribeNoticing = settings.noticingSettings.subscribe(() => {
    checkConnection();
    source.settingsChanged();
    withdrawUnsendable();
  });
  const unsubscribeExcluded = settings.excludedAppsSettings.subscribe(() => {
    source.settingsChanged();
    withdrawUnsendable();
  });
  const unsubscribeKeys = settings.decisionKeySettings.subscribe(checkConnection);
  const unsubscribeHealth = settings.decisionHealthSettings.subscribe(() =>
    newsTiming.conditionsChanged(),
  );
  const unsubscribeReasons = settings.speakingReasonsSettings.subscribe(() =>
    newsTiming.conditionsChanged(),
  );
  const unsubscribeAgent = deps.subscribeAgentConnected?.(() => newsTiming.conditionsChanged());
  const unsubscribeDeleted = activity.onDeleted(() => {
    source.activityDeleted();
    newsTiming.activityDeleted();
    deps.withdrawWaiting((env) => env.source === "noticing");
  });
  deps.register(() => {
    unsubscribeNoticing();
    unsubscribeExcluded();
    unsubscribeKeys();
    unsubscribeHealth();
    unsubscribeReasons();
    unsubscribeAgent?.();
    unsubscribeDeleted();
    source.stop();
  });
  void source.start();
  return { source: Object.assign(source, { newsTiming }) };
}
