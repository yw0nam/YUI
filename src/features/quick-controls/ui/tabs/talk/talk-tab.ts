/** The Talk first tab: the pace, day, cue and rare rows, with the redraw of what no store announces. */

import { createElement } from "react";
import { createPageRevision, pageStack } from "../../page-view";
import { createAgentConnected } from "../../proactive/noticing/agent-connected";
import { TalkTabView } from "./talk-tab-view";
import "./talk-tab.css";
import type { TabContext, TabController } from "../tab-controller";

export function createTalkTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const deps = {
    basePaceSettings: o.basePaceSettings,
    activeHoursSettings: o.activeHoursSettings,
    agentSettings: o.agentSettings,
    getPersona: o.getPersona,
    scheduleSettings: o.scheduleSettings,
    proactiveSettings: o.proactiveSettings,
    proactiveGapSettings: o.proactiveGapSettings,
    presenceSettings: o.presenceSettings,
    rateLimitSettings: o.rateLimitSettings,
    getRateLimitDefaults: o.getRateLimitDefaults,
    screenSettings: o.screenSettings,
    screenKnobSettings: o.screenKnobSettings,
    getScreenDefaults: o.getScreenDefaults,
    agentNotifySettings: o.agentNotifySettings,
    threadTurnsSettings: o.threadTurnsSettings,
    threadReactionsSettings: o.threadReactionsSettings,
    threadReactionThresholdsSettings: o.threadReactionThresholdsSettings,
    noticing: o.noticing && {
      deps: o.noticing,
      excludedApps: o.excludedAppsSettings,
      listOpenApps: o.listOpenApps ?? (async () => []),
      frontWindowSupported: () => o.sourceProvider.frontWindowSupported(),
      agent: createAgentConnected(o),
      openConnection: () => ctx.selectTab("connection"),
    },
    boundId: o.boundId,
    workflowSettings: o.workflowSettings,
    log: ctx.log,
  };
  const revision = createPageRevision();
  return {
    scope: "all",
    view: () =>
      pageStack((moved) => createElement(TalkTabView, { ...deps, revision: moved }), {
        revision,
        className: "yui-talk",
      }),
    refresh: revision.bump,
  };
}
