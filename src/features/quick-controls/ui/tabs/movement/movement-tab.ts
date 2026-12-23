/** The Movement tab: the Motion page, whole, then its Advanced fold. */

import { createElement, Fragment } from "react";
import { createMotionPage } from "../../motion/motion-page";
import { TabAdvanced } from "../tab-advanced";
import { eachController, type TabContext, type TabController } from "../tab-controller";
import { TabGroup } from "../tab-group";

export function createMovementTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const motion = createMotionPage({
    gazeSettings: o.gazeSettings,
    toolPanelsSettings: o.toolPanelsSettings,
    reactionMarksSettings: o.reactionMarksSettings,
    climbSettings: o.climbSettings,
    fallSettings: o.fallSettings,
    entranceSettings: o.entranceSettings,
    idleThrottleSettings: o.idleThrottleSettings,
    stepAsidePresentationsSettings: o.stepAsidePresentationsSettings,
    playfulReactionsSettings: o.playfulReactionsSettings,
    mouthTapeSettings: o.mouthTapeSettings,
    excludedAppsSettings: o.excludedAppsSettings,
    listOpenApps: o.listOpenApps,
    windows: o.windows,
    lipsync: o.lipsync,
    onPreview: o.onGainPreview,
    onPreviewEnd: o.onGainPreviewEnd,
    log: ctx.log,
  });
  const pages = [motion];
  return {
    scope: "all",
    view: () =>
      createElement(
        Fragment,
        null,
        createElement(TabGroup, { scope: "all" }, motion.view()),
        createElement(TabAdvanced, null),
      ),
    refresh: () => eachController(pages, "refresh"),
    entered: () => eachController(pages, "entered"),
    close: () => eachController(pages, "close"),
    dispose: () => eachController(pages, "dispose"),
  };
}
