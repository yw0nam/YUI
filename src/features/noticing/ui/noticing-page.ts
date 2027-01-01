/** Where Settings holds noticing: its tab, and the focus that opens its row on the next thing to do, or on the key. */

import type { SettingsFocus, SettingsTab } from "../../../settings/panels/settings-tabs";

export const NOTICING_PAGE = "talk" satisfies SettingsTab;
export const NOTICING_FOCUS = "noticing" satisfies SettingsFocus;
export const NOTICING_KEY_FOCUS = "noticing_key" satisfies SettingsFocus;
export const NOTICING_PICTURE_FOCUS = "noticing_picture" satisfies SettingsFocus;
