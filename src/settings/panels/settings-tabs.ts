// Settings tab identity — the suffix of each tab button's `yui-tab-*` element id.
export const TABS = ["talk", "voice", "character", "movement", "connection", "general"] as const;
export type SettingsTab = (typeof TABS)[number];

/** True when `v` is the id of a settings tab. */
export function isSettingsTab(v: unknown): v is SettingsTab {
  return typeof v === "string" && (TABS as readonly string[]).includes(v);
}

// Fields a settings request can ask the tab to focus, opening a closed disclosure that holds them.
const FOCUSES = [
  "chat_key",
  "permissions",
  "voice_input",
  "noticing",
  "noticing_key",
  "noticing_picture",
] as const;
export type SettingsFocus = (typeof FOCUSES)[number];

/** A settings tab to show and the field to focus there. */
export interface PageRequest {
  page: SettingsTab;
  focus?: SettingsFocus;
}

/** True when `v` is a field a settings request can ask to focus. */
export function isSettingsFocus(v: unknown): v is SettingsFocus {
  return typeof v === "string" && (FOCUSES as readonly string[]).includes(v);
}
