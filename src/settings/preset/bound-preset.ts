/** The page queries that bind a window to one preset (`?preset=`), name the preset a settings window edits (`?edit=`), and the page it opens on (`?page=`). */
import { isSettingsPage, type SettingsPage } from "../panels/settings-pages";

/** The page query binds a pet window to a preset whose membership the registry validates. */
export function readBoundPresetId(search = globalThis.location?.search ?? ""): string | null {
  return new URLSearchParams(search).get("preset") || null;
}

/** The page query names the settings page a window opens on, when it is one. */
export function readSettingsPage(search = globalThis.location?.search ?? ""): SettingsPage | null {
  const page = new URLSearchParams(search).get("page");
  return isSettingsPage(page) ? page : null;
}

/** The edit query names the preset a settings window edits, over its own. */
export function readEditPresetId(search = globalThis.location?.search ?? ""): string | null {
  return new URLSearchParams(search).get("edit") || null;
}
