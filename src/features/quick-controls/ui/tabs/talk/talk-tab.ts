/** The Talk first tab: the Proactive page, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { createProactivePage } from "../../proactive/proactive-page";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createTalkTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const proactive = createProactivePage({
    basePaceSettings: o.basePaceSettings,
    activeHoursSettings: o.activeHoursSettings,
    agentSettings: o.agentSettings,
    getPersona: o.getPersona,
    scheduleSettings: o.scheduleSettings,
    proactiveSettings: o.proactiveSettings,
    openPersona: () => ctx.selectTab("character"),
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
    boundId: o.boundId,
    workflowSettings: o.workflowSettings,
    log: ctx.log,
  });
  const pages = [proactive];
  return {
    scope: "all",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "all" }, proactive.view()),
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
