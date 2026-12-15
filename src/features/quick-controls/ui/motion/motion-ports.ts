/** What the Motion page reads, each repainting at once, and only while the panel is open. */

import { flushSync } from "react-dom";
import type {
  ExpressMotionSettings,
  ExpressMotionSettingsStore,
} from "../../../../settings/avatar/express-motion-settings";
import type {
  IdleMotionSettings,
  IdleMotionSettingsStore,
} from "../../../../settings/avatar/idle-motion-settings";
import type {
  createLipsyncSettings,
  LipsyncSettings,
} from "../../../../settings/avatar/lipsync-settings";
import type { IdleVariantPool } from "../../../../settings/avatar/motions/motion-catalog";
import type { SwitchRowStore } from "../switches/store-switch-row";

type Subscribe = (cb: () => void) => () => void;
type LipsyncStore = ReturnType<typeof createLipsyncSettings>;

export interface MotionPorts {
  lipsync: {
    current(): Readonly<LipsyncSettings>;
    subscribe: Subscribe;
    setGain(gain: number): void;
  };
  /** Absent where the idle motion section is not rendered. */
  idleMotion?: {
    settings: {
      current(): Readonly<IdleMotionSettings>;
      subscribe: Subscribe;
      setEnabled: IdleMotionSettingsStore["setEnabled"];
    };
    /** The read-only `idle` catalog entry; undefined until configs load. */
    getPool(): IdleVariantPool | undefined;
  };
  /** Absent where the express motion section is not rendered. */
  expressMotion?: {
    settings: {
      current(): Readonly<ExpressMotionSettings>;
      subscribe: Subscribe;
      setEnabled: ExpressMotionSettingsStore["setEnabled"];
      setAllEnabled: ExpressMotionSettingsStore["setAllEnabled"];
    };
    /** Agent-triggerable motion ids from the loaded catalog; empty until configs load. */
    getVocabulary(): readonly string[];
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
  idleMotion?: { settings: IdleMotionSettingsStore; getPool: () => IdleVariantPool | undefined };
  expressMotion?: { settings: ExpressMotionSettingsStore; getVocabulary: () => readonly string[] };
  gazeSettings?: SwitchRowStore;
  toolPanelsSettings?: SwitchRowStore;
  climbSettings?: SwitchRowStore;
  fallSettings?: SwitchRowStore;
  entranceSettings?: SwitchRowStore;
  idleThrottleSettings: SwitchRowStore;
  stepAsidePresentationsSettings: SwitchRowStore;
}): MotionPorts {
  const { lipsync, idleMotion, expressMotion } = deps;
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
    idleMotion: idleMotion && {
      settings: { ...idleMotion.settings, subscribe: whileOpen(idleMotion.settings.subscribe) },
      getPool: idleMotion.getPool,
    },
    expressMotion: expressMotion && {
      settings: {
        ...expressMotion.settings,
        subscribe: whileOpen(expressMotion.settings.subscribe),
      },
      getVocabulary: expressMotion.getVocabulary,
    },
    gaze: deps.gazeSettings && rowStore(deps.gazeSettings),
    toolPanels: deps.toolPanelsSettings && rowStore(deps.toolPanelsSettings),
    climb: deps.climbSettings && rowStore(deps.climbSettings),
    fall: deps.fallSettings && rowStore(deps.fallSettings),
    entrance: deps.entranceSettings && rowStore(deps.entranceSettings),
    idleThrottle: rowStore(deps.idleThrottleSettings),
    stepAsidePresentations: rowStore(deps.stepAsidePresentationsSettings),
  };
}
