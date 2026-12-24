/** Wires the focus-chair slice into the pet window: the running Focus, her readiness, the renderer port and the posture events. */

import type { CharacterAvailability } from "../../ambient/availability/character-availability";
import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { Dispatcher } from "../../dispatcher/dispatcher";
import type { WindowActiveHours } from "../../features/active-hours";
import { createFocusChair } from "../../features/focus-chair";
import type { Renderer } from "../../renderer";

export function wireFocusChair(deps: {
  activeHours: Pick<WindowActiveHours, "isFocusOn">;
  dispatcher: Pick<Dispatcher, "getPosture">;
  availability: Pick<CharacterAvailability, "isInTurnBodyFree" | "isConversationFree">;
  renderer: Pick<Renderer, "setArmchair" | "onArmchair" | "getCurrentMotion">;
  stage: EventTarget;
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
      posture: () => deps.dispatcher.getPosture().state,
      isBodyFree: deps.availability.isInTurnBodyFree,
      isConversationFree: deps.availability.isConversationFree,
      isAmbient: () => deps.renderer.getCurrentMotion()?.kind === "ambient",
      isEntranceRunning: deps.isEntranceRunning,
      stage: deps.stage,
      renderer: deps.renderer,
      pushSit: () => push("avatar.armchair_sit"),
      pushLeave: () => push("avatar.armchair_leave"),
      holdGazeDisabled: (holder) => deps.gaze.holdDisabled(holder),
      reducedMotion: prefersReducedMotion,
    }).dispose,
  );
}
