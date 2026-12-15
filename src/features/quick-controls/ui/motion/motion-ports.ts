/** What the Motion page reads, each repainting at once, and only while the panel is open. */

import { flushSync } from "react-dom";
import type {
  createLipsyncSettings,
  LipsyncSettings,
} from "../../../../settings/avatar/lipsync-settings";
import type { SwitchRowStore } from "../switches/store-switch-row";

type Subscribe = (cb: () => void) => () => void;
type LipsyncStore = ReturnType<typeof createLipsyncSettings>;

export interface MotionPorts {
  lipsync: {
    current(): Readonly<LipsyncSettings>;
    subscribe: Subscribe;
    setGain(gain: number): void;
  };
  /** Each motion switch row's store; an absent one's row is not rendered. */
  gaze?: SwitchRowStore;
  toolPanels?: SwitchRowStore;
  climb?: SwitchRowStore;
  fall?: SwitchRowStore;
  entrance?: SwitchRowStore;
  idleThrottle: SwitchRowStore;
  stepAsidePresentations: SwitchRowStore;
}

export function createMotionPorts(deps: {
  lipsync: LipsyncStore;
  gazeSettings?: SwitchRowStore;
  toolPanelsSettings?: SwitchRowStore;
  climbSettings?: SwitchRowStore;
  fallSettings?: SwitchRowStore;
  entranceSettings?: SwitchRowStore;
  idleThrottleSettings: SwitchRowStore;
  stepAsidePresentationsSettings: SwitchRowStore;
}): MotionPorts {
  const { lipsync } = deps;
  // A change repaints synchronously, so the DOM is current when the event that wrote the store returns.
  const whileOpen =
    (subscribe: Subscribe): Subscribe =>
    (cb) =>
      subscribe(() => flushSync(cb));
  const rowStore = (store: SwitchRowStore): SwitchRowStore => ({
    ...store,
    subscribe: whileOpen(store.subscribe),
  });
  return {
    lipsync: { ...lipsync, subscribe: whileOpen(lipsync.subscribe) },
    gaze: deps.gazeSettings && rowStore(deps.gazeSettings),
    toolPanels: deps.toolPanelsSettings && rowStore(deps.toolPanelsSettings),
    climb: deps.climbSettings && rowStore(deps.climbSettings),
    fall: deps.fallSettings && rowStore(deps.fallSettings),
    entrance: deps.entranceSettings && rowStore(deps.entranceSettings),
    idleThrottle: rowStore(deps.idleThrottleSettings),
    stepAsidePresentations: rowStore(deps.stepAsidePresentationsSettings),
  };
}
