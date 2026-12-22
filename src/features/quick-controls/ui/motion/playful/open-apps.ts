/** Reads the names of open apps for the excluded-apps quick picks. */

import type { WindowRect } from "../../../../../contract/types";

/** Names of the open apps' windows, one per app; [] outside Tauri or on failure. */
export async function listOpenApps(deps: {
  isTauri: () => boolean;
  invoke: (cmd: "list_windows") => Promise<readonly WindowRect[]>;
}): Promise<readonly string[]> {
  if (!deps.isTauri()) return [];
  try {
    const windows = await deps.invoke("list_windows");
    const seen = new Set<string>();
    const apps: string[] = [];
    for (const w of windows) {
      if (w.threadsWindow) continue;
      const name = w.ownerName?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      apps.push(name);
    }
    return apps;
  } catch {
    return [];
  }
}
