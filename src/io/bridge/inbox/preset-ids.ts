/** Synchronizes the preset ids main exposes to the loopback ingress, and binds main's preset for its tool commands. */
import { isTauri } from "../../../tauri-env";

type PresetInvoke = (command: "sync_preset_ids", args: { ids: string[] }) => Promise<unknown>;
type BindInvoke = (command: "bind_main_preset", args: { presetId: string }) => Promise<unknown>;

export async function syncPresetIds(
  ids: string[],
  deps?: { invoke?: PresetInvoke },
): Promise<string | null> {
  try {
    if (!deps?.invoke && !isTauri()) return null;
    const invoke = deps?.invoke ?? (await import("@tauri-apps/api/core")).invoke;
    await invoke("sync_preset_ids", { ids });
    return null;
  } catch (error) {
    return String(error);
  }
}

/** Binds main's active preset for the tool commands it calls; a refused bind returns its text. */
export async function bindMainPreset(
  presetId: string,
  deps?: { invoke?: BindInvoke },
): Promise<string | null> {
  try {
    if (!deps?.invoke && !isTauri()) return null;
    const invoke = deps?.invoke ?? (await import("@tauri-apps/api/core")).invoke;
    await invoke("bind_main_preset", { presetId });
    return null;
  } catch (error) {
    return String(error);
  }
}
