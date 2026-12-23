/** Wires the pet window's global summon and push-to-talk shortcuts and the stored push-to-talk setting. */

import type { EndpointsConfig } from "../../contract";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { ProactiveSource } from "../../features/proactive";
import {
  createRefusedShortcut,
  openMicOwnsMic,
  type RefusedShortcutBridge,
  wireShortcutSetting,
} from "../../features/push-to-talk";
import type { Logger } from "../../logger";
import type { SettingsFocus, SettingsTab } from "../../settings/panels/settings-tabs";
import type { SettingsStores } from "../../settings/settings-stores";
import { isMacOS } from "../../tauri-env";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import type { VoiceInputStatus } from "../../ui/chips/voice-input-status";
import { t } from "../../ui/i18n";
import { formatAccel } from "../../ui/input/format-accel";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import { wireGlobalShortcuts } from "../stage/wire-summon";
import type { TurnCore } from "../turn/turn-core";

export function wirePetShortcuts(deps: {
  bound?: boolean;
  surfaces: Pick<Surfaces, "summonInput" | "beginSpeech" | "pushSpeech" | "endSpeech">;
  bus: EventBus;
  resume: () => Promise<void>;
  peek: { active(): boolean; exit(): Promise<void> };
  summonAccelerator: string;
  isInputBlocked: () => boolean;
  getEndpoints: () => EndpointsConfig;
  getSttApiKey: () => Promise<string | undefined>;
  voiceInputStatus: Pick<VoiceInputStatus, "get">;
  core: Pick<TurnCore, "submitVoice" | "bargeIn" | "voice">;
  proactiveSource: Pick<ProactiveSource, "noteInteraction">;
  turnNotice: Pick<TurnNoticeStore, "show">;
  openSettings: (page: SettingsTab, focus?: SettingsFocus) => void;
  log: Logger;
  pushToTalkSettings: SettingsStores["pushToTalkSettings"];
  getPushToTalk: () => string;
  bridge: RefusedShortcutBridge;
  register: (dispose: () => void) => void;
}): ReturnType<typeof wireGlobalShortcuts> {
  const { surfaces, register } = deps;
  const refusedShortcut = createRefusedShortcut();
  const { summonHotkey, pushToTalk } = wireGlobalShortcuts({
    bound: deps.bound,
    surfaces,
    bus: deps.bus,
    resume: deps.resume,
    peek: deps.peek,
    summonAccelerator: deps.summonAccelerator,
    isInputBlocked: deps.isInputBlocked,
    onSummonRegisterFailed: (accelerator) => {
      surfaces.beginSpeech();
      surfaces.pushSpeech(t("hotkey.register_failed", { accelerator }));
      surfaces.endSpeech();
    },
    pushToTalk: {
      getEndpoints: deps.getEndpoints,
      getSttApiKey: deps.getSttApiKey,
      openMicActive: () => openMicOwnsMic(deps.voiceInputStatus.get().state),
      submit: (text) => {
        deps.core.submitVoice(text);
        deps.proactiveSource.noteInteraction();
      },
      bargeIn: () => deps.core.bargeIn(),
      onMicError: (code) => {
        deps.turnNotice.show({ message: t(`voice.error.${code}`) });
      },
      onTranscribeFailed: () => {
        deps.turnNotice.show({
          message: t("push_to_talk.stt_failed"),
          action: {
            label: t("push_to_talk.open_listening"),
            onClick: () => deps.openSettings("voice", "voice_input"),
          },
        });
      },
      onHeld: (held) => deps.core.voice.setPushToTalkHeld(held),
      onRegisterFailed: (accelerator) => {
        surfaces.beginSpeech();
        surfaces.pushSpeech(
          t("hotkey.push_to_talk_register_failed", {
            accelerator: formatAccel(accelerator, isMacOS()),
          }),
        );
        surfaces.endSpeech();
      },
      refused: refusedShortcut,
    },
    log: deps.log,
  });
  register(() => void summonHotkey.dispose());
  register(() => void pushToTalk.dispose());
  register(
    wireShortcutSetting({
      bound: deps.bound,
      store: deps.pushToTalkSettings,
      getPushToTalk: deps.getPushToTalk,
      shortcut: pushToTalk,
      refused: refusedShortcut,
      bridge: deps.bridge,
    }),
  );
  return { summonHotkey, pushToTalk };
}
