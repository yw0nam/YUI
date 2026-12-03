/** Main only: keeps the native system tray menu labels synced with the active UI language. */

import { setTrayLabels, type TrayLabels } from "../../io/window/tray-labels";
import type { Logger } from "../../logger";
import { isTauri } from "../../tauri-env";
import { subscribe as subscribeAppLocale, t } from "../../ui/i18n";

export type { TrayLabels };

function currentTrayLabels(): TrayLabels {
  return {
    toggle: t("tray.toggle"),
    dnd: t("tray.dnd"),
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
  if (!deps.setLabels && !isTauri()) return () => {};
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
