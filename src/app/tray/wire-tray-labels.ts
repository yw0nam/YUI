/** Main only: keeps the native system tray menu labels synced with the active UI language. */

import { setTrayLabels, type TrayLabels } from "../../io/window/tray-labels";
import type { Logger } from "../../logger";
import { subscribe as subscribeAppLocale, t } from "../../ui/i18n";

function currentTrayLabels(): TrayLabels {
  return {
    step_aside: t("tray.step_aside"),
    resume: t("tray.resume"),
    dnd: t("tray.dnd"),
    click_through: t("tray.click_through"),
    tooltip_stepped_aside: t("tray.tooltip_stepped_aside"),
    settings: t("tray.settings"),
    terminal: t("tray.terminal"),
    quit: t("tray.quit"),
  };
}

export function wireTrayLabels(deps: {
  log: Pick<Logger, "warn">;
  /** Injectable; defaults to reading the active UI language's tray strings. */
  getLabels?: () => TrayLabels;
  /** Injectable; defaults to subscribing to UI language changes. */
  subscribeLocale?: (cb: () => void) => () => void;
  /** Injectable; defaults to the `set_tray_labels` Tauri command. */
  setLabels?: (labels: TrayLabels) => Promise<void>;
}): () => void {
  const getLabels = deps.getLabels ?? currentTrayLabels;
  const subscribe = deps.subscribeLocale ?? subscribeAppLocale;
  const setLabels = deps.setLabels ?? setTrayLabels;
  const sync = (): void => {
    setLabels(getLabels()).catch((error: unknown) =>
      deps.log.warn("tray_labels_set_failed", { error: String(error) }),
    );
  };
  sync();
  return subscribe(sync);
}
