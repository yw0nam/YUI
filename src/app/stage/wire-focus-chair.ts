/** Wires the focus-chair slice into the pet window: the running Focus, her readiness, the renderer port and the posture events. */

import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { WindowActiveHours } from "../../features/active-hours";
import { createFocusChair } from "../../features/focus-chair";
import type { Renderer } from "../../renderer";
import type { TurnVoice } from "../turn/voice/wire-voice";

export function wireFocusChair(deps: {
  activeHours: Pick<WindowActiveHours, "isFocusOn">;
  availability: Pick<
    CharacterAvailability,
    "isStanding" | "isInTurnBodyFree" | "isConversationFree"
  >;
  renderer: Pick<Renderer, "setArmchair" | "onArmchair" | "getCurrentMotion">;
  stage: EventTarget;
  voice: Pick<TurnVoice, "onUtteranceStart">;
  bus: Pick<EventBus, "push">;
  gaze: { holdDisabled(holder: string): () => void };
  isEntranceRunning: () => boolean;
  register: (teardown: () => void) => void;
}): void {
  const push = (event_name: string): void => {
    deps.bus.push({ source: "timer_scheduler", event_name, ts: Date.now() });
  };
  deps.register(
    createFocusChair({
      isFocusOn: () => deps.activeHours.isFocusOn(),
      isStanding: deps.availability.isStanding,
      isBodyFree: deps.availability.isInTurnBodyFree,
      isConversationFree: deps.availability.isConversationFree,
      isAmbient: () => deps.renderer.getCurrentMotion()?.kind === "ambient",
      isEntranceRunning: deps.isEntranceRunning,
      stage: deps.stage,
      onLineStart: deps.voice.onUtteranceStart,
      renderer: deps.renderer,
      pushSit: () => push("avatar.armchair_sit"),
      pushLeave: () => push("avatar.armchair_leave"),
      holdGazeDisabled: (holder) => deps.gaze.holdDisabled(holder),
      reducedMotion: prefersReducedMotion,
    }).dispose,
  );
}
