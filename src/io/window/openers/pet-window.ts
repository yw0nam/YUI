/** Bound pet window opener: creates pet-<id> and lists the windows that exist. */
import type { BackgroundThrottlingPolicy } from "@tauri-apps/api/window";
import { createLogger } from "../../../logger";
import { windowLabel } from "../../../settings/preset/pet-windows";
import { isTauri } from "../../../tauri-env";
import { createAppWindow } from "./create-app-window";

const log = createLogger("pet-window");
export interface PetWindowOpener {
  open(id: string): Promise<void>;
  /** Returns native pet, settings, and message companion labels, or null in the browser. */
  existing(): Promise<string[] | null>;
  onDestroyed(id: string, cb: () => void): Promise<() => void>;
}
export async function openPetWindow(env: {
  isTauri: boolean;
  createTauriWindow: () => Promise<void>;
  openBrowserWindow: () => void;
}): Promise<void> {
  if (env.isTauri) await env.createTauriWindow();
  else env.openBrowserWindow();
}
export function createPetWindowOpener(): PetWindowOpener {
  return {
    async open(id) {
      try {
        await openPetWindow({
          isTauri: isTauri(),
          createTauriWindow: async () => {
            const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
            if (await WebviewWindow.getByLabel(windowLabel("pet", id))) return;
            // Window options mirror src-tauri/tauri.conf.json app.windows[0].
            await createAppWindow(windowLabel("pet", id), {
              url: `index.html?preset=${encodeURIComponent(id)}`,
              title: "YUI",
              width: 400,
              height: 600,
              transparent: true,
              decorations: false,
              alwaysOnTop: true,
              resizable: true,
              shadow: false,
              backgroundThrottling: "disabled" as BackgroundThrottlingPolicy,
            });
          },
          // The dev build opens a tab; this runs after an await, so a popup blocker may drop it.
          openBrowserWindow: () => {
            window.open(`/?preset=${encodeURIComponent(id)}`, `yui-${windowLabel("pet", id)}`);
          },
        });
        log.info("pet_window_open", { preset: id });
      } catch (error) {
        log.error("pet_window_open_failed", { preset: id, error: String(error) });
        throw error;
      }
    },
    async existing() {
      if (!isTauri()) return null;
      const { getAllWebviewWindows } = await import("@tauri-apps/api/webviewWindow");
      return (await getAllWebviewWindows())
        .filter((w) => /^(pet|settings|message)-/.test(w.label))
        .map((w) => w.label);
    },
    async onDestroyed(id, cb) {
      if (!isTauri()) return () => {};
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      const win = await WebviewWindow.getByLabel(windowLabel("pet", id));
      return win ? win.once("tauri://destroyed", cb) : () => {};
    },
  };
}
