/** The Connection tab: the connection, what she may see and touch, and the plugins; its fields one by one in Advanced. */

import { createElement, Fragment } from "react";
import { createConnectionSection } from "../../connection/connection-section";
import { createPermissions } from "../../perms/permissions";
import { createPlugins } from "../../plugins/plugins";
import { TabAdvanced } from "../tab-advanced";
import type { TabContext, TabController } from "../tab-controller";

export function createConnectionTab(ctx: TabContext): TabController {
  const { options: o, log } = ctx;
  const section = createConnectionSection({
    endpointsSettings: o.endpointsSettings,
    chatKeySettings: o.chatKeySettings,
    agentSettings: o.agentSettings,
    getEndpointDefaults: o.getEndpointDefaults,
    getDefaultChatApi: o.getDefaultChatApi,
    getChatApiKey: o.getChatApiKey,
    getFetch: o.getFetch,
    webSocketClient: o.webSocketClient,
    onConnected: () => o.onFirstConversationConnected?.(),
    // The replay greets on an empty conversation, then opens her input.
    onTalk: () => o.onReplayFirstConversation?.(),
    openVoice: () => ctx.selectTab("voice"),
    log,
  });
  const { connection } = section;
  const permissions = createPermissions({
    settings: o.settings,
    sourceProvider: o.sourceProvider,
    connection,
    excludedApps: o.excludedAppsSettings,
    listOpenApps: o.listOpenApps ?? (async () => []),
    openScreenSettings: o.openScreenSettings,
    log,
    localAccessSection: o.localAccessSection,
  });
  const plugins = o.plugins ? createPlugins({ ...o.plugins, connection, log }) : undefined;
  return {
    scope: "character",
    view: () =>
      createElement(
        Fragment,
        null,
        section.card(),
        permissions.view(),
        plugins?.view(),
        createElement(TabAdvanced, null, section.fields()),
      ),
    refresh(): void {
      section.refresh();
      permissions.refresh();
    },
    entered(): void {
      section.entered();
      permissions.entered();
      plugins?.entered();
    },
    close: section.close,
    dispose: () => plugins?.dispose(),
  };
}
