/** The General tab: the General and History pages, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { createGeneralPage } from "../../general/general-page";
import { createHistoryPage } from "../../history/history-page";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createGeneralTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const general = createGeneralPage({
    themeSettings: o.themeSettings,
    textSizeSettings: o.textSizeSettings,
    userNameSettings: o.userNameSettings,
    getPersona: o.getPersona,
    onGuide: o.onGuide,
    onReplay: o.onReplayFirstConversation,
    startAtLoginRow: o.startAtLoginRow,
    onOpenDevtools: o.onOpenDevtools,
    log: ctx.log,
  });
  const history = o.transcript
    ? createHistoryPage({
        transcript: o.transcript,
        signalHistory: o.signalHistory,
        sessionDiagnostics: o.sessionDiagnostics,
        announceSessionReset: o.announceSessionReset,
        clearLocalAccess: o.clearLocalAccess,
        webSocketClient: o.webSocketClient,
        isWebSocketMode: ctx.isWebSocketMode,
        delegations: ctx.delegationFeed,
        agentSettings: o.agentSettings,
        getPersona: o.getPersona,
        log: ctx.log,
      })
    : null;
  const pages = [general, history];
  return {
    scope: "all",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "all" }, general.view()),
        history ? createElement(TabGroup, { scope: "character" }, history.view()) : null,
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
