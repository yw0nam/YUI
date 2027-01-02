/** Wires the pet window's signal chips, dispatcher sources and Thread turns. */

import type { ConfigStore } from "../../config/store";
import type { CandidateRecorder } from "../../dispatcher/backend/candidate-recorder";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { ProactivePacer } from "../../dispatcher/core/proactive-pacer";
import type { Dispatcher } from "../../dispatcher/dispatcher";
import type { WindowActiveHours } from "../../features/active-hours";
import { wireNoticing } from "../../features/noticing";
import { wireSignalChips } from "../../features/signals";
import type { EffectiveHold } from "../../features/step-aside";
import { wireThreadTurns } from "../../features/threads";
import type { SettingsBridge } from "../../io/bridge/settings-bridge";
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import type { ThreadsClient } from "../../io/threads/threads-client";
import type { ScreenCapturer } from "../../io/window/capture/screen-source-provider";
import { mergeScreen } from "../../settings/capture/screen-settings";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import { readBoundPresetId } from "../../settings/preset/bound-preset";
import type { SettingsStores } from "../../settings/settings-stores";
import type { createPetWindowTools } from "./pet-window-tools";
import type { TurnCore } from "./turn-core";
import { wireDispatcherSources } from "./wire-sources";
import type { StateReaderWiring } from "./wire-state-reader";
import { waitingItemsOf } from "./wire-waiting";

export function wirePetSources(deps: {
  mount: HTMLElement;
  signalHistory: Parameters<typeof wireSignalChips>[0]["signalHistory"];
  bus: EventBus;
  config: Pick<ConfigStore, "get">;
  settings: Pick<
    SettingsStores,
    | "presenceSettings"
    | "proactiveSettings"
    | "scheduleSettings"
    | "agentNotifySettings"
    | "screenSettings"
    | "screenKnobSettings"
    | "lastTogetherSettings"
    | "threadTurnsSettings"
    | "noticingSettings"
    | "noticingTimingSettings"
    | "decisionKeySettings"
    | "decisionHealthSettings"
    | "speakingReasonsSettings"
    | "excludedAppsSettings"
  >;
  dispatcher: Pick<
    Dispatcher,
    "isPipelineBusy" | "subscribePipelineBusy" | "waiting" | "canStart" | "withdrawWaiting"
  >;
  pacer: Pick<ProactivePacer, "isHolding" | "subscribe">;
  hold: Pick<EffectiveHold, "held" | "suspended" | "subscribe">;
  paceFactor: () => number;
  onCharacterAddressed: SettingsBridge["onCharacterAddressed"];
  onUserTurnRouted: SettingsBridge["onUserTurnRouted"];
  core: Pick<
    TurnCore,
    "submitUser" | "setSources" | "setProactiveSource" | "voice" | "turns" | "getCardText"
  >;
  petTools: Pick<ReturnType<typeof createPetWindowTools>, "setWaiting">;
  stateReader: Pick<StateReaderWiring, "bindWaiting">;
  threads: Pick<ThreadsClient, "snapshot" | "subscribe" | "threads"> | null;
  chatHistory: { entriesAfterLastBoundary(): ChatHistoryEntry[] };
  /** The name this window's character goes by now. */
  characterName: () => string;
  candidates: CandidateRecorder;
  /** This window's active hours: its Focus end is a lull. */
  activeHours: Pick<WindowActiveHours, "subscribeFocusEnded">;
  /** Whether this window's character agent can write her lines now. */
  agentConnected: () => boolean;
  screenCapturer: Pick<ScreenCapturer, "capture">;
  subscribeAgentConnected?: (cb: () => void) => () => void;
  register: (dispose: () => void) => void;
}): Pick<
  ReturnType<typeof wireDispatcherSources>,
  "proactiveSource" | "signalsSource" | "drainSignals"
> & {
  signalChips: ReturnType<typeof wireSignalChips>;
  noticingSource: ReturnType<typeof wireNoticing>["source"];
} {
  const { settings, register } = deps;
  const signalChips = wireSignalChips({
    mount: deps.mount,
    signalHistory: deps.signalHistory,
    onLineBegin: (cb) =>
      deps.core.voice.onUtteranceStart((line) => cb(deps.core.turns.signals(line))),
    register,
  });
  let noticingSource: ReturnType<typeof wireNoticing>["source"] | undefined;
  const {
    proactiveSource,
    scheduleSource,
    signalsSource,
    milestoneSource,
    screenSource,
    addressedSource,
    routedUserSource,
    drainSignals,
    lull,
  } = wireDispatcherSources({
    bus: deps.bus,
    presenceSettings: settings.presenceSettings,
    proactiveSettings: settings.proactiveSettings,
    scheduleSettings: settings.scheduleSettings,
    agentNotifySettings: settings.agentNotifySettings,
    screenSettings: settings.screenSettings,
    lastTogetherSettings: settings.lastTogetherSettings,
    getScreenConfig: () => mergeScreen(deps.config.get().screen, settings.screenKnobSettings.get()),
    pipelineBusy: {
      isBusy: deps.dispatcher.isPipelineBusy,
      subscribe: deps.dispatcher.subscribePipelineBusy,
    },
    pacer: deps.pacer,
    hold: deps.hold,
    paceFactor: deps.paceFactor,
    onCharacterAddressed: deps.onCharacterAddressed,
    onUserTurnRouted: deps.onUserTurnRouted,
    submitUser: deps.core.submitUser,
    selfPresetId: presetIdForWindow(),
    onSignalArrival: signalChips.onArrival,
    noticing: {
      takesOver: () => noticingSource?.takesOver() === true,
      cueAskable: () => noticingSource?.cueAskable() === true,
      quiet: (cue) => noticingSource?.quiet(cue),
      newsTiming: { onGroup: (group) => noticingSource?.newsTiming.onGroup(group) },
    },
    hiddenApp: (app) => settings.noticingSettings.hidesApp(settings.excludedAppsSettings, app),
    onSignalUpdate: signalChips.onUpdate,
    candidates: deps.candidates,
    subscribeFocusEnded: (cb) => deps.activeHours.subscribeFocusEnded(cb),
  });
  const wiredNoticing = wireNoticing({
    bus: deps.bus,
    canStart: deps.dispatcher.canStart,
    withdrawWaiting: deps.dispatcher.withdrawWaiting,
    settings: {
      noticingSettings: settings.noticingSettings,
      noticingTimingSettings: settings.noticingTimingSettings,
      decisionKeySettings: settings.decisionKeySettings,
      decisionHealthSettings: settings.decisionHealthSettings,
      speakingReasonsSettings: settings.speakingReasonsSettings,
      excludedAppsSettings: settings.excludedAppsSettings,
      presenceSettings: settings.presenceSettings,
    },
    threads: deps.threads,
    chatHistory: deps.chatHistory,
    getConversationName: deps.characterName,
    signalsBuffered: () => signalsSource.peek(),
    getCardText: deps.core.getCardText,
    isMain: readBoundPresetId() === null,
    lull,
    agentConnected: deps.agentConnected,
    screenCapturer: deps.screenCapturer,
    subscribeAgentConnected: deps.subscribeAgentConnected,
    register,
  });
  noticingSource = wiredNoticing.source;
  noticingSource.newsTiming.bindPromote(signalsSource.promote);
  noticingSource.newsTiming.bindUnpromote(signalsSource.unpromoteAll);
  deps.core.setSources({
    signals: signalsSource,
    schedule: scheduleSource,
    noticing: wiredNoticing.source,
  });
  const waitingItems = () =>
    waitingItemsOf({ dispatcher: deps.dispatcher, signals: signalsSource });
  deps.petTools.setWaiting(waitingItems);
  deps.stateReader.bindWaiting(() => waitingItems().length);
  deps.core.setProactiveSource(proactiveSource);
  register(proactiveSource.stop);
  register(scheduleSource.stop);
  register(signalsSource.stop);
  register(lull.dispose);
  register(
    wireThreadTurns({
      threads: deps.threads,
      level: () => settings.threadTurnsSettings.get().level,
      offer: signalsSource.offer,
      withdraw: signalsSource.withdraw,
    }),
  );
  register(milestoneSource.stop);
  register(screenSource.stop);
  register(addressedSource.stop);
  register(routedUserSource.stop);
  return {
    signalChips,
    noticingSource: wiredNoticing.source,
    proactiveSource,
    signalsSource,
    drainSignals,
  };
}
