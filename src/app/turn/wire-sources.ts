/** The dispatcher's utterance sources, built and started. */
import type { ScreenConfig } from "../../config/validators/screen";
import type { SignalGroup } from "../../contract";
import type { CandidateRecorder } from "../../dispatcher/backend/candidate-recorder";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { Lull } from "../../dispatcher/core/lull";
import {
  composePacedPipelineBusy,
  type PacedPipelineBusy,
} from "../../dispatcher/core/paced-pipeline-busy";
import type { ProactivePacer } from "../../dispatcher/core/proactive-pacer";
import { decidedByModel } from "../../dispatcher/core/trigger-family";
import type { SkillTurnSubmit } from "../../dispatcher/sources/skill-turns";
import { type AddressedSource, createAddressedSource } from "../../features/addressed";
import {
  createMilestoneSource,
  createProactiveSource,
  createScheduleSource,
  createScreenSource,
  type DueCue,
  type MilestoneSource,
  type ProactiveSource,
  type ScheduleSource,
  type ScreenSource,
} from "../../features/proactive";
import { createSignalsSource, type SignalsSource } from "../../features/signals";
import type { EffectiveHold } from "../../features/step-aside";
import { createRoutedUserSource } from "../../features/unified";
import type { CharacterAddressed, UserTurnRouted } from "../../io/bridge/settings-bridge";
import type { AgentNotifySettings } from "../../settings/backend/agent-notify-settings";
import type { ProactiveSettings } from "../../settings/cues/proactive-settings";
import type { ScheduleSettings } from "../../settings/cues/schedule-settings";
import type { ClampedIntSettingsStore } from "../../settings/persisted-store";
import type { LastTogetherStore } from "../../settings/presence/last-together-settings";
import { wireLull } from "./wire-lull";

/**
 * Wires the tier-2 sources: proactiveSource (idle cues), scheduleSource (time-of-day cues),
 * signalsSource (batch, catchup, urgent, requested reminders), milestoneSource (the once-a-day first activity),
 * screenSource (screen transitions), addressedSource and routedUserSource (turns for her),
 * with drainSignals handing the signals buffers to the milestone turn. Admission gates presence
 * and the proactive gap centrally; `present_max_idle_ms` only tells a source when the user
 * counts as present, and the schedule source offers its due cues while the user is away.
 * Created and started; the started refs are returned for interaction-notes and teardown.
 */
export function wireDispatcherSources(deps: {
  bus: EventBus;
  presenceSettings: Pick<ClampedIntSettingsStore, "get">;
  proactiveSettings: { get(): ProactiveSettings };
  scheduleSettings: { get(): ScheduleSettings };
  agentNotifySettings: { get(): AgentNotifySettings };
  screenSettings: { get(): { enabled: boolean } };
  getScreenConfig: () => ScreenConfig;
  pipelineBusy: PacedPipelineBusy;
  /** This pet window's proactive gap — a hold reads as busy to the batched lull and bound sends. */
  pacer: Pick<ProactivePacer, "isHolding" | "subscribe">;
  /** The effective hold — reads as busy to the batched and urgent inboxes, and empties the gestures' drain; only its suspension reaches a requested reminder. */
  hold: Pick<EffectiveHold, "held" | "suspended" | "subscribe">;
  /** This pet window's pace factor now — scales the proactive cues' idle_min, re-read on each call. */
  paceFactor: () => number;
  /** Subscribes to the character-addressed bridge events this preset is named in. */
  onCharacterAddressed: (cb: (event: CharacterAddressed) => void) => () => void;
  /** Subscribes to the unified chat window's messages routed to this preset. */
  onUserTurnRouted: (cb: (event: UserTurnRouted) => void) => () => void;
  /** Where a routed message enters as a user turn. */
  submitUser: SkillTurnSubmit;
  /** This window's preset id — the addressed and routed sources keep only events naming it. */
  selfPresetId: string;
  /** The window's last-presence store: the milestone source reads it for the payload and records present ticks. */
  lastTogetherSettings: Pick<LastTogetherStore, "get" | "record">;
  /** Called with each parsed signal group as it arrives. */
  onSignalArrival?: (group: SignalGroup) => void;
  /** Noticing owns screen transitions and idle cues while the model decides those families. */
  noticing?: {
    takesOver(): boolean;
    cueAskable(): boolean;
    quiet(cue: DueCue): void;
    newsTiming?: { onGroup(group: SignalGroup): void };
  };
  /** Whether an app's windows are hidden while noticing is on. */
  hiddenApp?: (app?: string) => boolean;
  /** Called with a plugin's update of a group it sent before. */
  onSignalUpdate?: (group: SignalGroup) => void;
  /** Records a screen reaction the presence gate refused. */
  candidates: CandidateRecorder;
  /** This window's Focus end; a Focus end is a lull. */
  subscribeFocusEnded?: (cb: () => void) => () => void;
}): {
  proactiveSource: ProactiveSource;
  scheduleSource: ScheduleSource;
  signalsSource: SignalsSource;
  milestoneSource: MilestoneSource;
  screenSource: ScreenSource;
  addressedSource: AddressedSource;
  routedUserSource: ReturnType<typeof createRoutedUserSource>;
  /** The gestures' drain: empty during do-not-disturb, so the held signals wait in their buffer. */
  drainSignals: () => SignalGroup[];
  lull: Lull;
} {
  const {
    bus,
    presenceSettings,
    proactiveSettings,
    scheduleSettings,
    agentNotifySettings,
    screenSettings,
    getScreenConfig,
    pipelineBusy,
    pacer,
    hold,
    paceFactor,
    lastTogetherSettings,
    candidates,
  } = deps;
  const holdBusy = {
    isHolding: () => hold.held(),
    subscribe: (cb: (holding: boolean) => void) => hold.subscribe(() => cb(hold.held())),
  };
  const pacedPipelineBusy = composePacedPipelineBusy({
    pipelineBusy: composePacedPipelineBusy({ pipelineBusy, hold: pacer }),
    hold: holdBusy,
  });
  const urgentPipelineBusy = composePacedPipelineBusy({ pipelineBusy, hold: holdBusy });
  const timeSensitivePipelineBusy = composePacedPipelineBusy({
    pipelineBusy,
    hold: {
      isHolding: hold.suspended,
      subscribe: (cb) => hold.subscribe(() => cb(hold.suspended())),
    },
  });
  const noticingTakesOver = (): boolean => deps.noticing?.takesOver() === true;
  const proactiveSource = createProactiveSource({
    bus,
    present_max_idle_ms: presenceSettings.get().value,
    getCues: () => {
      const factor = paceFactor();
      return proactiveSettings
        .get()
        .entries.map((cue) => ({ ...cue, idle_min: cue.idle_min * factor }));
    },
    // The character's own idle-cue switch decides whether a cue exists at all.
    isEnabled: () => proactiveSettings.get().enabled,
    isNoticingActive: () => decidedByModel("idle_cue", deps.noticing?.cueAskable() === true),
    onDueCue: (cue) => deps.noticing?.quiet(cue),
  });
  void proactiveSource.start();
  const scheduleSource = createScheduleSource({
    bus,
    getCues: () => scheduleSettings.get().entries,
    isEnabled: () => scheduleSettings.get().enabled,
  });
  void scheduleSource.start();
  const lull = wireLull({
    presentMaxIdleMs: () => presenceSettings.get().value,
    subscribeFocusEnded: deps.subscribeFocusEnded,
  });
  const signalsSource = createSignalsSource({
    bus,
    present_max_idle_ms: presenceSettings.get().value,
    isEnabled: () => agentNotifySettings.get().enabled,
    isPipelineBusy: pacedPipelineBusy.isBusy,
    subscribePipelineBusy: pacedPipelineBusy.subscribe,
    isUrgentPipelineBusy: urgentPipelineBusy.isBusy,
    subscribeUrgentPipelineBusy: urgentPipelineBusy.subscribe,
    isTimeSensitivePipelineBusy: timeSensitivePipelineBusy.isBusy,
    subscribeTimeSensitivePipelineBusy: timeSensitivePipelineBusy.subscribe,
    onArrival: deps.onSignalArrival,
    onBatchedNews: deps.noticing?.newsTiming?.onGroup,
    onUpdate: deps.onSignalUpdate,
    lull,
  });
  void signalsSource.start();
  const milestoneSource = createMilestoneSource({
    bus,
    present_max_idle_ms: presenceSettings.get().value,
    isEnabled: () => scheduleSettings.get().enabled,
    drainSignals: () => signalsSource.drain(),
    lastTogether: lastTogetherSettings,
  });
  void milestoneSource.start();
  const screenSource = createScreenSource({
    bus,
    present_max_idle_ms: presenceSettings.get().value,
    getConfig: getScreenConfig,
    isEnabled: () =>
      screenSettings.get().enabled && !decidedByModel("screen_app_switched", noticingTakesOver()),
    hiddenApp: deps.hiddenApp,
    noteInteraction: proactiveSource.noteInteraction,
    onRefused: (env) => candidates.end(env, "dropped", "not_present"),
  });
  void screenSource.start();
  const addressedSource = createAddressedSource({
    bus,
    selfPresetId: deps.selfPresetId,
    subscribe: deps.onCharacterAddressed,
  });
  addressedSource.start();
  const routedUserSource = createRoutedUserSource({
    selfPresetId: deps.selfPresetId,
    subscribe: deps.onUserTurnRouted,
    submit: (...args) => {
      proactiveSource.noteInteraction();
      deps.submitUser(...args);
    },
  });
  routedUserSource.start();
  return {
    proactiveSource,
    scheduleSource,
    signalsSource,
    milestoneSource,
    screenSource,
    addressedSource,
    routedUserSource,
    drainSignals: () => (hold.held() ? [] : signalsSource.drain()),
    lull,
  };
}
