/** The plugins on the Connection tab: their group, and the entry that loads the catalog. */

import { createElement } from "react";
import type { McpHost, McpHostManage } from "../../../../io/mcp-host/mcp-host";
import type { Logger } from "../../../../logger";
import type { PageView } from "../page-view";
import type { ConnectionSet } from "../perms/permissions-group";
import { PluginsGroup } from "./plugins-group";
import { createPluginsState } from "./plugins-state";
import "./plugins.css";

export interface Plugins extends PageView {
  /** The tab was entered: the catalog loads unless a load is in flight. */
  entered(): void;
  /** Releases the host subscription and the catalog timer. */
  dispose(): void;
}

export function createPlugins(deps: {
  host: McpHost;
  manage: McpHostManage;
  connection: ConnectionSet;
  log: Logger;
}): Plugins {
  const state = createPluginsState(deps);
  return {
    view: () => createElement(PluginsGroup, { state, connection: deps.connection }),
    entered: () => state.load(),
    dispose: () => state.dispose(),
  };
}
