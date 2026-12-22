/** The pet window's status label: createStatusLabel with its adapters, registered for teardown. */
import type { WindowActiveHours } from "../../features/active-hours";
import { micSettingsOpener } from "../../io/voice/open-mic-settings";
import type { ClickThroughSettings } from "../../settings/panels/click-through-settings";
import type { SettingsPage } from "../../settings/panels/settings-pages";
import type { SettingsStores } from "../../settings/settings-stores";
import { isMacOS, isTauri } from "../../tauri-env";
import type { AllCommandsCue } from "../../ui/chips/all-commands-cue";
import { createStatusLabel, type StatusLabel } from "../../ui/chips/status-label";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import type { VoiceInputStatus } from "../../ui/chips/voice-input-status";

export function wirePetStatusLabel(deps: {
  mount: HTMLElement;
  settings: Pick<SettingsStores, "screenshotSettings" | "screenSettings" | "restSettings">;
  voice: VoiceInputStatus;
  rest: Pick<WindowActiveHours, "rest" | "subscribeRest">;
  allCommands: AllCommandsCue | undefined;
  clickThrough: ClickThroughSettings;
  /** Read when called; the settings opener is created further down the window entry. */
  onOpenSettings: (page?: SettingsPage) => void;
  notice: TurnNoticeStore;
  info: TurnNoticeStore;
  register: (teardown: () => void) => void;
}): StatusLabel {
  const statusLabel = createStatusLabel({
    mount: deps.mount,
    settings: deps.settings.screenshotSettings,
    screenSettings: deps.settings.screenSettings,
    voice: deps.voice,
    rest: deps.rest,
    onEndRest: () => deps.settings.restSettings.end(),
    onToggleVoice: () => deps.voice.set("idle"),
    allCommands: deps.allCommands,
    clickThrough: deps.clickThrough,
    onOpenSettings: deps.onOpenSettings,
    onOpenMicSettings: micSettingsOpener({ tauri: isTauri(), mac: isMacOS() }),
    notice: deps.notice,
    info: deps.info,
  });
  deps.register(() => statusLabel.dispose());
  return statusLabel;
}
