/** The Movement tab: when she moves alone, the bubble row, then the expression and quiet rows in Advanced. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import type { BubbleDisplaySettingsStore } from "../../../../../settings/appearance/bubble-display-settings";
import { t } from "../../../../../ui/i18n";
import { BubbleDisplayRow } from "../../motion/bubble/bubble-display-row";
import { ClimbRow } from "../../motion/climb-row";
import type { GainPreview } from "../../motion/gain/gain-preview";
import { GainRow } from "../../motion/gain/gain-row";
import type { MotionPorts } from "../../motion/motion-ports";
import { MouthTapeRow } from "../../motion/mouth-tape-row";
import { PlayfulRow } from "../../motion/playful/playful-row";
import { StoreSwitchRow } from "../../switches/store-switch-row";
import { TabAdvanced } from "../tab-advanced";
import { TabGroup } from "../tab-group";

export interface MovementTabViewProps {
  ports: MotionPorts;
  preview: GainPreview;
  log: Logger;
  /** The presentation signal exists on Windows only. */
  windows: boolean;
  bubbleDisplaySettings?: BubbleDisplaySettingsStore;
  /** Moves when Settings opens; the open-app list is read again. */
  revision: number;
}

export function MovementTabView({
  ports,
  preview,
  log,
  windows,
  bubbleDisplaySettings,
  revision,
}: MovementTabViewProps) {
  const playfulOn = useSyncExternalStore(
    ports.playfulReactions.subscribe,
    () => ports.playfulReactions.get().enabled,
  );

  return (
    <>
      <TabGroup
        scope="all"
        title={t("motion.group_alone")}
        help={windows ? `${t("playful.sub")} ${t("presentation.sub")}` : t("playful.sub")}
      >
        <div className="yui-group">
          {ports.gaze ? (
            <StoreSwitchRow
              className="yui-gaze-switch"
              labelKey="gaze.label"
              ariaKey="gaze.label"
              store={ports.gaze}
              logKey="gaze_toggle"
              log={log}
            />
          ) : null}
          {ports.climb ? <ClimbRow store={ports.climb} log={log} /> : null}
          {ports.fall ? (
            <StoreSwitchRow
              className="yui-fall-switch"
              labelKey="fall.label"
              ariaKey="fall.label"
              store={ports.fall}
              logKey="fall_toggle"
              log={log}
            />
          ) : null}
          {windows ? (
            <StoreSwitchRow
              className="yui-presentation-switch"
              labelKey="presentation.label"
              ariaKey="presentation.label"
              store={ports.stepAsidePresentations}
              logKey="presentation_toggle"
              log={log}
            />
          ) : null}
          <PlayfulRow
            playfulReactions={ports.playfulReactions}
            windowPushOtherApps={ports.windowPushOtherApps}
            windowMovePermission={ports.windowMovePermission}
            excludedApps={ports.excludedApps}
            listOpenApps={ports.listOpenApps}
            windows={windows}
            revision={revision}
            log={log}
          />
        </div>
      </TabGroup>
      {bubbleDisplaySettings ? (
        <TabGroup
          scope="all"
          title={t("bubble_display.label")}
          help={t("bubble_display.voice_only_sub")}
        >
          <div className="yui-group">
            <BubbleDisplayRow store={bubbleDisplaySettings} log={log} />
          </div>
        </TabGroup>
      ) : null}
      <TabAdvanced>
        <TabGroup scope="all" title={t("motion.group_expression")} help={t("toolPanels.sub")}>
          <div className="yui-group">
            <GainRow lipsync={ports.lipsync} preview={preview} log={log} />
            {ports.toolPanels ? (
              <StoreSwitchRow
                className="yui-tool-panels-switch"
                labelKey="toolPanels.label"
                ariaKey="toolPanels.label"
                store={ports.toolPanels}
                logKey="tool_panels_toggle"
                log={log}
              />
            ) : null}
            {ports.reactionMarks ? (
              <StoreSwitchRow
                className="yui-reaction-marks-switch"
                labelKey="reactionMarks.label"
                ariaKey="reactionMarks.label"
                store={ports.reactionMarks}
                logKey="reaction_marks_toggle"
                log={log}
              />
            ) : null}
            <MouthTapeRow store={ports.mouthTape} dimmed={!playfulOn} log={log} />
            {ports.entrance ? (
              <StoreSwitchRow
                className="yui-entrance-switch"
                labelKey="entrance.label"
                ariaKey="entrance.label"
                store={ports.entrance}
                logKey="entrance_toggle"
                log={log}
              />
            ) : null}
          </div>
        </TabGroup>
        <TabGroup scope="all" title={t("motion.group_quiet")} help={t("perf.idle_sub")}>
          <div className="yui-group">
            <StoreSwitchRow
              className="yui-idle-throttle-switch"
              labelKey="perf.idle_label"
              ariaKey="perf.idle_label"
              store={ports.idleThrottle}
              logKey="idle_throttle_toggle"
              log={log}
            />
          </div>
        </TabGroup>
      </TabAdvanced>
    </>
  );
}
