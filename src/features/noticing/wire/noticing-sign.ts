/** Wires the notebook and its menu over the noticing stores, the activity record and front-window support. */

import type { ActivityClient } from "../../../io/activity/activity-client";
import { createDecisionCheck } from "../../../io/decision/decision-check";
import { createLogger } from "../../../logger";
import { noticingTiming } from "../../../settings/noticing/noticing-timing-settings";
import type { SettingsFocus, SettingsTab } from "../../../settings/panels/settings-tabs";
import type { SettingsStores } from "../../../settings/settings-stores";
import type { NoticingLastPicture } from "../../../ui/chips/noticing-tell";
import { createNoticingSignController, type NoticingSign } from "../ui/noticing-sign-controller";

export type { NoticingSign } from "../ui/noticing-sign-controller";

export interface AgentConnected {
  get(): boolean;
  subscribe(cb: () => void): () => void;
}

export interface NoticingSignDeps {
  settings: Pick<
    SettingsStores,
    | "noticingSettings"
    | "noticingTimingSettings"
    | "decisionHealthSettings"
    | "excludedAppsSettings"
    | "decisionKeySettings"
    | "screenshotSettings"
  >;
  activity: Pick<ActivityClient, "onStatus" | "deleteSince" | "deleteAll">;
  /** Whether noticing stands in for the screen changes now. */
  takesOver(): boolean;
  /** Whether the character's agent can write her lines now. */
  agentConnected: AgentConnected;
  /** The app last in front that is not YUI. */
  frontApp(): string | undefined;
  /** Runs when the front app changes. */
  subscribeFrontApp: (cb: () => void) => () => void;
  /** Whether front-window capture works on this OS. */
  frontWindowSupported: () => Promise<boolean>;
  /** The last window picture the model read. */
  lastPicture: () => NoticingLastPicture | null;
  /** Runs when the last read picture changes. */
  subscribeLastPicture: (cb: () => void) => () => void;
  openSettings(page: SettingsTab, focus?: SettingsFocus): void;
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** Opens the macOS Screen Recording pane; absent where there is none. */
  openScreenSettings?: () => void;
  openUrl(url: string): Promise<void>;
  register: (dispose: () => void) => void;
}

const log = createLogger("noticing-sign");

export function createNoticingSign(deps: NoticingSignDeps): NoticingSign {
  const { activity, register } = deps;
  const {
    noticingSettings,
    noticingTimingSettings,
    decisionHealthSettings,
    excludedAppsSettings,
    decisionKeySettings,
    screenshotSettings,
  } = deps.settings;
  const check = createDecisionCheck({
    settings: noticingSettings,
    keys: decisionKeySettings,
    health: decisionHealthSettings,
    timeoutMs: () => noticingTiming(noticingTimingSettings.get()).response_timeout_ms,
    getFetch: deps.getFetch,
  });
  const controller = createNoticingSignController({
    settings: deps.settings,
    activity,
    check,
    takesOver: deps.takesOver,
    agentConnected: deps.agentConnected,
    frontApp: deps.frontApp,
    lastPicture: deps.lastPicture,
    openSettings: deps.openSettings,
    openScreenSettings: deps.openScreenSettings,
    openUrl: deps.openUrl,
    log,
  });
  const offs = [
    deps.agentConnected.subscribe(controller.changed),
    noticingSettings.subscribe(controller.changed),
    activity.onStatus(controller.heardStatus),
    decisionHealthSettings.subscribe(controller.healthChanged),
    excludedAppsSettings.subscribe(controller.changed),
    screenshotSettings.subscribe(controller.changed),
    deps.subscribeFrontApp(controller.changed),
    deps.subscribeLastPicture(controller.changed),
  ];
  void deps.frontWindowSupported().then(
    (ok) => controller.setSupported(ok),
    () => {},
  );
  register(() => {
    controller.dispose();
    for (const off of offs) off();
  });

  return { menu: controller.menu, tell: controller.tell };
}
