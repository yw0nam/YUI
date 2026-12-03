/** Syncs the system tray menu item labels with the active UI language. */

import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../../tauri-env";

export interface TrayLabels {
  toggle: string;
  dnd: string;
  settings: string;
  terminal: string;
  quit: string;
}

export function setTrayLabels(labels: TrayLabels): Promise<void> {
  if (!isTauri()) return Promise.resolve();
  return invoke<void>("set_tray_labels", { labels });
}
