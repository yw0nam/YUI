/** What differs by where a plugin comes from; string fields are i18n keys. */

import type { PluginErrorCode, PluginHostPlugin } from "../../../../io/mcp-host/mcp-host";

export interface SourceInfo {
  review: string;
  /** Step 1's warning under the shield line. */
  warning: { key: string; strong: boolean } | null;
  removeLabel: string;
  confirm: string;
  confirmGo: string;
  removeFailed: string;
  /** Installed from the catalog, which offers its updates. */
  fromCatalog: boolean;
  /** The action row shows the plugin's folder where a catalog plugin shows its update. */
  showsFolder: boolean;
}

const FROM_CATALOG = {
  removeLabel: "plugins.delete",
  confirm: "plugins.confirm_delete",
  confirmGo: "plugins.delete",
  removeFailed: "plugins.err_remove",
  fromCatalog: true,
  showsFolder: false,
};

export const SOURCES: Record<PluginHostPlugin["source"], SourceInfo> = {
  official: {
    ...FROM_CATALOG,
    review: "plugins.reviewed_official",
    warning: null,
  },
  community: {
    ...FROM_CATALOG,
    review: "plugins.reviewed_community",
    warning: { key: "plugins.warn_community", strong: true },
  },
  local: {
    review: "plugins.reviewed_local",
    warning: { key: "plugins.warn_local", strong: false },
    removeLabel: "plugins.remove_local",
    confirm: "plugins.confirm_remove_local",
    confirmGo: "plugins.remove_go",
    removeFailed: "plugins.err_remove_local",
    fromCatalog: false,
    showsFolder: true,
  },
  agent: {
    ...FROM_CATALOG,
    review: "plugins.reviewed_local",
    warning: null,
    fromCatalog: false,
  },
};

/** A managing call's rejection: its lead's i18n key, the host's string, its code when the host gave one, and whether Retry repeats the update. */
export interface Failure {
  lead: string;
  message: string;
  code?: PluginErrorCode;
  retry?: boolean;
}
