/** Wires one pet window's Click-through store to its hit-test controller and the system tray check. */

import type { HitTestController } from "../../../io/window/pet/hit-test";
import { createLogger } from "../../../logger";
import type { FlagSettingsStore } from "../../../settings/persisted-store";
import type { ClickThroughTray } from "../io/click-through-tray";

const log = createLogger("wire-click-through");

/** Applies stored Click-through at boot, drives hit-testing and tray reporting, and accepts tray clicks. */
export function wireClickThrough(deps: {
  store: Pick<FlagSettingsStore, "get" | "setEnabled" | "subscribe">;
  hitTest: Pick<HitTestController, "setPassthrough">;
  tray: ClickThroughTray;
}): () => void {
  const { store, hitTest, tray } = deps;
  const apply = (on: boolean): void => {
    hitTest.setPassthrough(on);
    void tray
      .report(on)
      .catch((error) => log.warn("tray_click_through_report_failed", { on, error: String(error) }));
  };
  if (store.get().enabled) apply(true);
  const offStore = store.subscribe(({ enabled }) => apply(enabled));
  const offTray = tray.onTrayClick((on) => store.setEnabled(on));
  return () => {
    offTray();
    offStore();
  };
}
