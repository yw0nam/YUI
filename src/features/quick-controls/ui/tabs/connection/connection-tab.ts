/** The Connection tab: the Connection, Permissions and Plugins pages, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { createConnectionPage } from "../../connection/connection-page";
import { createPermsPage } from "../../perms/perms-page";
import { createPluginsPage } from "../../plugins/plugins-page";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createConnectionTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const connection = createConnectionPage({
    guided: {
      endpointsSettings: o.endpointsSettings,
      getEndpointDefaults: o.getEndpointDefaults,
      getDefaultChatApi: o.getDefaultChatApi,
      chatKeySettings: o.chatKeySettings,
      webSocketClient: o.webSocketClient,
      onConnected: () => o.onFirstConversationConnected?.(),
      onGuide: o.onGuide,
      openVoice: () => ctx.selectTab("voice"),
    },
    detail: {
      endpointsSettings: o.endpointsSettings,
      chatKeySettings: o.chatKeySettings,
      getEndpointDefaults: o.getEndpointDefaults,
      getDefaultChatApi: o.getDefaultChatApi,
      webSocketClient: o.webSocketClient,
      agentSettings: o.agentSettings,
      getChatApiKey: o.getChatApiKey,
      getFetch: o.getFetch,
      log: ctx.log,
    },
  });
  const perms = createPermsPage({
    settings: o.settings,
    sourceProvider: o.sourceProvider,
    log: ctx.log,
    localAccessSection: o.localAccessSection,
  });
  const plugins = o.plugins ? createPluginsPage({ ...o.plugins, log: ctx.log }) : undefined;
  const pages = [connection, perms, plugins];
  return {
    scope: "character",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "character" }, connection.view()),
        createElement(TabGroup, { scope: "all" }, perms.view()),
        plugins ? createElement(TabGroup, { scope: "all" }, plugins.view()) : null,
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
