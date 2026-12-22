/** Applies the push-to-talk shortcut at start and on each stored change, and publishes the refused one to the settings window. */

import type { ShortcutBinding } from "../../../io/window/pet/shortcut-registry";
import type { PushToTalkSettingsStore } from "../../../settings/voice/push-to-talk-settings";
import {
  publishRefusedShortcut,
  type RefusedShortcut,
  type RefusedShortcutBridge,
} from "../io/refused-shortcut";

export function wireShortcutSetting(deps: {
  bound?: boolean;
  store: Pick<PushToTalkSettingsStore, "subscribe">;
  getPushToTalk: () => string;
  shortcut: Pick<ShortcutBinding, "apply">;
  refused: RefusedShortcut;
  bridge: RefusedShortcutBridge;
}): () => void {
  if (deps.bound) return () => {};
  const unpublish = publishRefusedShortcut({ store: deps.refused, bridge: deps.bridge });
  const apply = () => void deps.shortcut.apply(deps.getPushToTalk());
  apply();
  const unsubscribe = deps.store.subscribe(apply);
  return () => {
    unsubscribe();
    unpublish();
  };
}
