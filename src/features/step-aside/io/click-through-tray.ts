/** The tray's Click-through check: this window reports its state, and a tray click comes back. */

import { invoke } from "@tauri-apps/api/core";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";

const log = createLogger("click-through-tray");

export interface ClickThroughTray {
  /** Records or clears this window's contribution to the tray's check. */
  report(on: boolean): Promise<void>;
  /** Calls `cb` with the new checked value after a click on the tray item. */
  onTrayClick(cb: (on: boolean) => void): () => void;
}

export function createClickThroughTray(): ClickThroughTray {
  return {
    async report(on) {
      if (!isTauri()) return;
      await invoke<void>("set_tray_click_through", { on });
    },
    onTrayClick(cb) {
      if (!isTauri()) return () => {};
      let unlisten: (() => void) | undefined;
      let disposed = false;
      void import("@tauri-apps/api/event")
        .then((m) => m.listen<boolean>("tray-click-through", (event) => cb(!!event.payload)))
        .then((un) => {
          if (disposed) un();
          else unlisten = un;
        })
        .catch((error) => log.warn("tray_click_through_listen_failed", { error: String(error) }));
      return () => {
        disposed = true;
        unlisten?.();
        unlisten = undefined;
      };
    },
  };
}
