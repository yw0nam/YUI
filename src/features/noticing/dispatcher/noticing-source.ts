/** Whether noticing is active and the source that asks the decision model for a speaking reason. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityEntry } from "../../../io/activity/activity-client";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { DecisionProvider } from "../../../settings/noticing/decision-key-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type { SpeakingReasonsSettings } from "../../../settings/noticing/speaking-reasons-settings";

export function noticingActive(
  settings: Pick<NoticingSettings, "enabled" | "paused" | "provider" | "accepted">,
): boolean {
  return settings.enabled && !settings.paused && settings.accepted[settings.provider];
}

export interface NoticingConnection {
  provider: DecisionProvider;
  address?: string;
  key: string;
}

export interface NoticingSourceDeps {
  bus: Pick<{ push(env: BusEnvelope): boolean }, "push">;
  canStart: (env: BusEnvelope) => boolean;
  decide: (
    input: DecisionDecideInput,
    signal?: AbortSignal,
  ) => Promise<DecisionAnswer | DecisionFailure>;
  now?: () => number;
  listen?: OsEventListen;
  settings: () => NoticingSettings;
  connection: () => NoticingConnection;
  reasons: () => SpeakingReasonsSettings;
  health: { get(): DecisionHealth; set(health: DecisionHealth): void };
  isExcluded: (app: string | null | undefined) => boolean;
  presentMaxIdleMs: () => number;
  recent: (minutes: number) => Promise<ActivityEntry[]>;
  similar: (title: string) => Promise<ActivityEntry[]>;
  getWaitingThreadTitles: () => string[];
  getCardText: () => string;
  getConversation: () => { role: "user" | "assistant"; text: string }[];
  getSpokenLine: () => string | undefined;
  spendReason?: (id: string) => void;
  logger?: Logger;
}

export interface NoticingSource {
  start(): Promise<void>;
  stop(): void;
  active(): boolean;
  /** A due idle cue handed over by the proactive source. */
  quiet(): void;
  /** A newly deliverable batched signal group arrived. */
  news(): void;
  /** Settings changed: aborts and clears work when inactive or an excluded app is in front. */
  settingsChanged(): void;
  /** The connection changed: a refused or used-up answer is forgotten. */
  connectionChanged(): void;
  /** A turn ended ok; records the spoken line and spends a one-use row when text was spoken. */
  onTurnSpoken(env: BusEnvelope, spokeText: boolean): void;
}

export function createNoticingSource(_deps: NoticingSourceDeps): NoticingSource {
  return {
    async start() {},
    stop() {},
    active: () => false,
    quiet() {},
    news() {},
    settingsChanged() {},
    connectionChanged() {},
    onTurnSpoken() {},
  };
}
