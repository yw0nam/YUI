// Settings tab identity — the suffix of each tab button's `yui-tab-*` element id.
export const TABS = ["talk", "voice", "character", "movement", "connection", "general"] as const;
export type SettingsTab = (typeof TABS)[number];

/** True when `v` is the id of a settings tab. */
export function isSettingsTab(v: unknown): v is SettingsTab {
  return typeof v === "string" && (TABS as readonly string[]).includes(v);
}

/** A field a settings request asks the tab to focus, opening a closed disclosure that holds it. */
export type SettingsFocus = "chat_key" | "permissions" | "voice_input";

/** A settings tab to show and the field to focus there. */
export interface PageRequest {
  page: SettingsTab;
  focus?: SettingsFocus;
}

/** True when `v` is a field a settings request can ask to focus. */
export function isSettingsFocus(v: unknown): v is SettingsFocus {
  return v === "chat_key" || v === "permissions" || v === "voice_input";
}
