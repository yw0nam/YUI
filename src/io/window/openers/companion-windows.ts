/** Native companion requests and owner observation keep window lifetimes together. */
import { createLogger } from "../../../logger";
import { windowLabel } from "../../../settings/preset/pet-windows";
import { isTauri } from "../../../tauri-env";

const log = createLogger("companion-windows");
export async function closeCompanions(id: string): Promise<void> {
  if (!isTauri()) return;
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  await Promise.all(
    (["settings", "message", "artifact", "letters"] as const).map(async (kind) => {
      try {
        await (await WebviewWindow.getByLabel(windowLabel(kind, id)))?.close();
      } catch (error) {
        log.warn("companion_close_failed", { preset: id, kind, error: String(error) });
      }
    }),
  );
}
export function watchOwner(
  id: string,
  close: () => void | Promise<void>,
): Promise<{ alive: boolean; dispose(): void }> {
  return watchOwnerLabel(windowLabel("pet", id), close);
}

/** Calls `close` once the window labelled `label` is gone, or at once when it is not there. */
export async function watchOwnerLabel(
  label: string,
  close: () => void | Promise<void>,
): Promise<{ alive: boolean; dispose(): void }> {
  if (!isTauri()) return { alive: true, dispose() {} };
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const owner = await WebviewWindow.getByLabel(label);
  if (!owner) {
    await close();
    return { alive: false, dispose() {} };
  }
  let alive = true;
  const ownerGone = () => {
    alive = false;
    void Promise.resolve(close()).catch((error) =>
      log.warn("companion_close_failed", { owner: label, error: String(error) }),
    );
  };
  const off = await owner.once("tauri://destroyed", ownerGone);
  if (!(await WebviewWindow.getByLabel(label))) ownerGone();
  return {
    get alive() {
      return alive;
    },
    dispose: off,
  };
}
