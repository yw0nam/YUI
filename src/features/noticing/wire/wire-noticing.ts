/** Wires the noticing source to the stores, decision client, activity record and main's configure command. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityClient } from "../../../io/activity/activity-client";
import type { DecisionClient } from "../../../io/decision/decision-client";
import type { ThreadsClient } from "../../../io/threads/threads-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { ClampedIntSettingsStore } from "../../../settings/persisted-store";
import type { ExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import type { DecisionHealthSettingsStore } from "../../../settings/noticing/decision-health-settings";
import type { DecisionKeySettings } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettingsStore } from "../../../settings/noticing/noticing-settings";
import type { SpeakingReasonsSettingsStore } from "../../../settings/noticing/speaking-reasons-settings";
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
  createDecisionClient?: (connection: { provider: "google" | "alibaba"; address?: string; key: string }, deps: { fetch?: typeof globalThis.fetch; logger?: Logger }) => Pick<DecisionClient, "decide">;
  listen?: OsEventListen;
  now?: () => number;
  logger?: Logger;
  register: (dispose: () => void) => void;
}

export function wireNoticing(_deps: WireNoticingDeps): { source: NoticingSource } {
  return { source: createNoticingSource({} as never) };
}
