/** Wires the focus-chair slice into the pet window: the running Focus, her readiness, the renderer port and the posture events. */

import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { FillerConfig } from "../../config/validators/filler";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { WindowActiveHours } from "../../features/active-hours";
import { createFocusChair, type FocusChair } from "../../features/focus-chair";
import type { Renderer } from "../../renderer";
import type { SettingsStores } from "../../settings/settings-stores";
import { effectiveFillerEmotion } from "../../settings/voice/filler-emotions";
import type { TurnVoice } from "../turn/voice/wire-voice";

export function wireFocusChair(deps: {
  activeHours: Pick<WindowActiveHours, "isFocusOn">;
  availability: Pick<CharacterAvailability, "canStartMotion" | "isConversationFree">;
  renderer: Pick<Renderer, "setArmchair" | "onArmchair">;
  stage: EventTarget;
  voice: Pick<TurnVoice, "onUtteranceStart" | "talksInSleep" | "sleepTalk">;
  /** Calls `listener` with each turn the dispatcher admits. */
  onTurnAdmitted(listener: () => void): () => void;
  bus: Pick<EventBus, "push">;
  gaze: { holdDisabled(holder: string): () => void };
  getConfig: () => { filler: Pick<FillerConfig, "emotions"> };
  fillerSettings: Pick<SettingsStores["fillerSettings"], "get">;
  isEntranceRunning: () => boolean;
  /** Whether tool panels are showing, which wakes her from the doze. */
  isToolsActive?: () => boolean;
  register: (teardown: () => void) => void;
}): Pick<FocusChair, "doze" | "isDozing" | "onAwake" | "pressWokeFromDeep"> {
  const push = (event_name: string): void => {
    deps.bus.push({ source: "timer_scheduler", event_name, ts: Date.now() });
  };
  const chair = createFocusChair({
    isFocusOn: () => deps.activeHours.isFocusOn(),
    canStartMotion: deps.availability.canStartMotion,
    isConversationFree: deps.availability.isConversationFree,
    isEntranceRunning: deps.isEntranceRunning,
    stage: deps.stage,
    onLineStart: deps.voice.onUtteranceStart,
    onTurnAdmitted: deps.onTurnAdmitted,
    talksInSleep: deps.voice.talksInSleep,
    sleepTalk: deps.voice.sleepTalk,
    renderer: deps.renderer,
    pushSit: () => push("avatar.armchair_sit"),
    pushLeave: () => push("avatar.armchair_leave"),
    holdGazeDisabled: (holder) => deps.gaze.holdDisabled(holder),
    reducedMotion: prefersReducedMotion,
    isToolsActive: deps.isToolsActive,
    wakeFaces: () => {
      const config = deps.getConfig().filler;
      const custom = deps.fillerSettings.get().customEmotions;
      return {
        light: effectiveFillerEmotion(custom, config, "wake_light") ?? null,
        deep: effectiveFillerEmotion(custom, config, "wake_deep") ?? null,
      };
    },
  });
  deps.register(chair.dispose);
  return chair;
}
