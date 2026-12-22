/** Builds the pet window's effective hold and the away port its side windows follow. */

import type { WindowActiveHours } from "../../features/active-hours";
import {
  createEffectiveHold,
  type EffectiveHold,
  type HoldSource,
  type ScreenLock,
  type StepAsideClient,
} from "../../features/step-aside";

export function createPetHold(deps: {
  activeHours: Pick<WindowActiveHours, "dnd">;
  stepAside: Pick<StepAsideClient, "get" | "isAway" | "subscribe">;
  screenLock: Pick<ScreenLock, "get" | "subscribe">;
}): { hold: EffectiveHold; away: HoldSource<boolean> } {
  const hold = createEffectiveHold({
    rest: {
      get: () => deps.activeHours.dnd.get().enabled,
      subscribe: (cb) =>
        deps.activeHours.dnd.subscribe(() => cb(deps.activeHours.dnd.get().enabled)),
    },
    away: { get: deps.stepAside.get, subscribe: deps.stepAside.subscribe },
    lock: { get: deps.screenLock.get, subscribe: deps.screenLock.subscribe },
  });
  return {
    hold,
    away: {
      get: deps.stepAside.isAway,
      subscribe: (cb) => deps.stepAside.subscribe(() => cb(deps.stepAside.isAway())),
    },
  };
}
