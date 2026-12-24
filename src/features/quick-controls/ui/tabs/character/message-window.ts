/** The detached bubble's switch: on is the popped mode, locked off while the unified chat window shows. */

import type { MessageWindowSettingsStore } from "../../../../../settings/panels/message-window-settings";
import type { UnifiedShown } from "../../../../../settings/unified/unified-shown";
import { isTauri } from "../../../../../tauri-env";
import type { SwitchRowLock, SwitchRowStore } from "../../switches/store-switch-row";

export interface MessageWindowRow {
  store: SwitchRowStore;
  lock?: SwitchRowLock;
}

export function createMessageWindowRow(
  settings: MessageWindowSettingsStore | undefined,
  unifiedShown: UnifiedShown | undefined,
): MessageWindowRow | undefined {
  // The browser dev build has one window, so there is nothing to detach into.
  if (!settings || !isTauri()) return undefined;
  return {
    store: {
      get: () => ({ enabled: settings.get().mode === "popped" }),
      setEnabled: (on) => settings.setMode(on ? "popped" : "docked"),
      subscribe: settings.subscribe,
    },
    lock: unifiedShown && {
      reasonKey: "message_window.locked_unified",
      get: unifiedShown.get,
      subscribe: (cb) => unifiedShown.subscribe(() => cb()),
    },
  };
}
