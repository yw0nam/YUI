/** The Movement tab: the motion ports and gain preview, their redraw on open and the preview end on close. */

import { createElement } from "react";
import { createGainPreview } from "../../motion/gain/gain-preview";
import { createMotionPorts } from "../../motion/motion-ports";
import { createPageRevision, pageStack } from "../../page-view";
import { MovementTabView } from "./movement-tab-view";
import "./movement-tab.css";
import type { TabContext, TabController } from "../tab-controller";

export function createMovementTab(ctx: TabContext): TabController {
  const o = ctx.options;
  const ports = createMotionPorts({
    lipsync: o.lipsync,
    gazeSettings: o.gazeSettings,
    toolPanelsSettings: o.toolPanelsSettings,
    reactionMarksSettings: o.reactionMarksSettings,
    climbSettings: o.climbSettings,
    fallSettings: o.fallSettings,
    entranceSettings: o.entranceSettings,
    idleThrottleSettings: o.idleThrottleSettings,
    stepAsidePresentationsSettings: o.stepAsidePresentationsSettings,
    playfulReactionsSettings: o.playfulReactionsSettings,
    windowPushOtherAppsSettings: o.windowPushOtherAppsSettings,
    windowMovePermission: o.windowMovePermission,
    mouthTapeSettings: o.mouthTapeSettings,
    excludedAppsSettings: o.excludedAppsSettings,
    listOpenApps: o.listOpenApps,
  });
  const preview = createGainPreview({
    onPreview: o.onGainPreview,
    onPreviewEnd: o.onGainPreviewEnd,
  });
  const revision = createPageRevision();
  return {
    scope: "all",
    view: () =>
      pageStack(
        (n) =>
          createElement(MovementTabView, {
            ports,
            preview,
            log: ctx.log,
            windows: o.windows,
            bubbleDisplaySettings: o.bubbleDisplaySettings,
            revision: n,
          }),
        { revision, className: "yui-movement" },
      ),
    refresh: revision.bump,
    close: preview.end,
  };
}
