/** The General tab: the display, the user, the character's conversations and the help; Developer Tools in Advanced. */

import { createElement, Fragment } from "react";
import { DevtoolsRow } from "../../general/devtools-row";
import { DisplayGroup } from "../../general/display-group";
import { HelpRow } from "../../general/help/help-row";
import { YouGroup } from "../../general/you-group";
import { createHistory } from "../../history/history";
import { TabAdvanced } from "../tab-advanced";
import type { TabContext, TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createGeneralTab(ctx: TabContext): TabController {
  const { options: o, log } = ctx;
  const history = o.transcript
    ? createHistory({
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
        log,
      })
    : undefined;
  return {
    scope: "all",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(DisplayGroup, {
          themeSettings: o.themeSettings,
          textSizeSettings: o.textSizeSettings,
          log,
        }),
        createElement(YouGroup, {
          store: o.userNameSettings,
          getPersona: o.getPersona,
          startAtLoginRow: o.startAtLoginRow,
        }),
        history?.view(),
        o.onGuide
          ? createElement(
              TabGroup,
              { scope: "all" },
              createElement(HelpRow, { onGuide: o.onGuide, onReplay: o.onReplayFirstConversation }),
            )
          : null,
        o.onOpenDevtools
          ? createElement(
              TabAdvanced,
              null,
              createElement(DevtoolsRow, { onOpen: o.onOpenDevtools }),
            )
          : null,
      ),
    refresh: () => history?.refresh(),
  };
}
