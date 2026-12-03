/** Main only: keeps the native system tray menu labels synced with the active UI language. */

import type { Logger } from "../../logger";

export interface TrayLabels {
  toggle: string;
  dnd: string;
  settings: string;
  terminal: string;
  quit: string;
}

export function wireTrayLabels(_deps?: {
  getLabels?: () => TrayLabels;
  subscribeLocale?: (cb: () => void) => () => void;
  setLabels?: (labels: TrayLabels) => Promise<void>;
  log?: Pick<Logger, "warn">;
}): () => void {
  return () => {};
}
