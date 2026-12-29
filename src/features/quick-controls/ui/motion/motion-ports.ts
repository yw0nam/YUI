/** What the Movement tab reads, each repainting at once, and only while the panel is open. */

import { flushSync } from "react-dom";
import type { WindowMovePermission } from "../../../../io/window/window-move-permission";
import type {
  createLipsyncSettings,
  LipsyncSettings,
} from "../../../../settings/avatar/lipsync-settings";
import type { ExcludedAppsSettings } from "../../../../settings/playful/excluded-apps-settings";
import type { ExcludedAppsPort } from "../excluded-apps/excluded-apps-list";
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
  reactionMarks?: SwitchRowStore;
  climb?: SwitchRowStore;
  fall?: SwitchRowStore;
  entrance?: SwitchRowStore;
  idleThrottle: SwitchRowStore;
  stepAsidePresentations: SwitchRowStore;
  /** Device-wide Playful reactions switch (menu resistance and control reactions). */
  playfulReactions: SwitchRowStore;
  /** Device-wide switch: her idle push may move other apps' windows. */
  windowPushOtherApps: SwitchRowStore;
  /** macOS Accessibility permission for pushing other apps' windows. */
  windowMovePermission: WindowMovePermission;
  /** Device-wide Mouth tape switch. */
  mouthTape: SwitchRowStore;
  /** Device-wide excluded apps where playful reactions pause while frontmost. */
  excludedApps: ExcludedAppsPort;
  /** Names of currently open apps for the excluded-apps quick picks; [] when none can be read. */
  listOpenApps: () => Promise<readonly string[]>;
}

export function createMotionPorts(deps: {
  lipsync: LipsyncStore;
  gazeSettings?: SwitchRowStore;
  toolPanelsSettings?: SwitchRowStore;
  reactionMarksSettings?: SwitchRowStore;
  climbSettings?: SwitchRowStore;
  fallSettings?: SwitchRowStore;
  entranceSettings?: SwitchRowStore;
  idleThrottleSettings: SwitchRowStore;
  stepAsidePresentationsSettings: SwitchRowStore;
  playfulReactionsSettings: SwitchRowStore;
  windowPushOtherAppsSettings: SwitchRowStore;
  windowMovePermission?: WindowMovePermission;
  mouthTapeSettings: SwitchRowStore;
  excludedAppsSettings: ExcludedAppsSettings;
  listOpenApps?: () => Promise<readonly string[]>;
}): MotionPorts {
  const { lipsync, excludedAppsSettings } = deps;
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
    reactionMarks: deps.reactionMarksSettings && rowStore(deps.reactionMarksSettings),
    climb: deps.climbSettings && rowStore(deps.climbSettings),
    fall: deps.fallSettings && rowStore(deps.fallSettings),
    entrance: deps.entranceSettings && rowStore(deps.entranceSettings),
    idleThrottle: rowStore(deps.idleThrottleSettings),
    stepAsidePresentations: rowStore(deps.stepAsidePresentationsSettings),
    playfulReactions: rowStore(deps.playfulReactionsSettings),
    windowPushOtherApps: rowStore(deps.windowPushOtherAppsSettings),
    windowMovePermission: deps.windowMovePermission ?? {
      read: async () => "not_needed",
      request: async () => {},
      openSettings: () => {},
    },
    mouthTape: rowStore(deps.mouthTapeSettings),
    excludedApps: {
      get: excludedAppsSettings.get,
      add: excludedAppsSettings.add,
      remove: excludedAppsSettings.remove,
      includes: excludedAppsSettings.includes,
      isFull: excludedAppsSettings.isFull,
      subscribe: whileOpen((cb) => excludedAppsSettings.subscribe(() => cb())),
    },
    listOpenApps: deps.listOpenApps ?? (async () => []),
  };
}
