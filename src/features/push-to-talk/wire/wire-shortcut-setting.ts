/** Applies a stored push-to-talk shortcut and publishes the refused one to the settings window. */

import type { SettingsBridge } from "../../../io/bridge/settings-bridge";
import type { ShortcutBinding } from "../../../io/window/pet/shortcut-registry";
import type { PushToTalkSettingsStore } from "../../../settings/voice/push-to-talk-settings";
import { publishRefusedShortcut, type RefusedShortcut } from "../io/refused-shortcut";

export function wireShortcutSetting(deps: {
  bound?: boolean;
  store: Pick<PushToTalkSettingsStore, "subscribe">;
  getPushToTalk: () => string;
  shortcut: Pick<ShortcutBinding, "apply">;
  refused: RefusedShortcut;
  bridge: Pick<SettingsBridge, "emitPushToTalkRefused" | "onPushToTalkRefusedAsk">;
}): () => void {
  if (deps.bound) return () => {};
  const unsubscribe = deps.store.subscribe(() => {
    void deps.shortcut.apply(deps.getPushToTalk());
  });
  const unpublish = publishRefusedShortcut({ store: deps.refused, bridge: deps.bridge });
  return () => {
    unsubscribe();
    unpublish();
  };
}
