/** The noticing source's public dependencies and interface. */

import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { Lull } from "../../../dispatcher/core/lull";
import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { ScreenCaptureResult } from "../../../io/window/capture/screenshot-context";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type { NoticingTiming } from "../../../settings/noticing/noticing-timing-settings";
import type { SpeakingReasonsSettings } from "../../../settings/noticing/speaking-reasons-settings";
import type { NoticingLastPicture } from "../../../ui/chips/noticing-tell";
import type { WaitingThread } from "./finished-turn";
import type { Ask } from "./moment-slots";
import type { IdleCue } from "./moments";
import type { WindowPicture } from "./window-picture";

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
  reasons: () => SpeakingReasonsSettings;
  health: { get(): DecisionHealth; set(health: DecisionHealth): void };
  isExcluded: (app: string | null | undefined) => boolean;
  presentMaxIdleMs: () => number;
  recent: (minutes: number) => Promise<ActivityEntry[]>;
  similar: (title: string) => Promise<ActivityEntry[]>;
  facts: (app: string, title: string) => Promise<ActivityFacts>;
  getWaitingThreadTitles: () => WaitingThread[];
  /** The recent chat lines while the conversation switch is on; undefined while it is off. */
  getConversation: () => string[] | undefined;
  getCardText: () => string;
  spendReason?: (id: string) => void;
  logger?: Logger;
  /** The shared lull a break reason waits for. */
  lull: Pick<Lull, "isInLull" | "subscribe">;
  /** Whether her agent is connected; nothing is asked and noticing does not take over while false. */
  agentConnected: () => boolean;
  /** One front-window capture at the capturer's size limit. */
  capture: () => Promise<ScreenCaptureResult>;
  /** The effective noticing times, read at each check. */
  timing: () => NoticingTiming;
}

export interface NoticingSource {
  start(): Promise<void>;
  stop(): void;
  /** Switch on, not paused, and the chosen provider's key accepted. */
  active(): boolean;
  /** active(), her agent is connected, the model may be asked, and an enabled unrested row exists. */
  takesOver(): boolean;
  /** active(), her agent is connected, and the model may be asked now (for the due idle cue). */
  cueAskable(): boolean;
  /** Whether a waiting noticed turn may still be sent now. */
  maySend(env: BusEnvelope): boolean;
  /** A due idle cue handed over by the proactive source. */
  quiet(cue: IdleCue): void;
  /** Settings changed: aborts and clears work when inactive. */
  settingsChanged(): void;
  /** The connection changed: a request in flight is aborted, an answer from earlier is forgotten. */
  connectionChanged(): void;
  /** A turn ended ok; notes what spoke, spends one-use rows and logs how each reason ended. */
  onTurnSpoken(env: BusEnvelope, spokeText: boolean): void;
  /** The record's deleted span must not be sent: clears request, held, pending, pairs and current window. */
  activityDeleted(): void;
  /** The kept picture of a turn, emptied when taken. */
  pictureFor(seqId: number | undefined): WindowPicture | null;
  /** The app of the last picture the model read and when. */
  readonly lastPicture: NoticingLastPicture | null;
  /** Runs when `lastPicture` is updated or cleared. */
  subscribeLastPicture(cb: () => void): () => void;
}

/** One decision request in flight. */
export type NoticingInFlight = {
  controller: AbortController;
  ask: Ask;
  withConversation: boolean;
  withPicture: boolean;
};
