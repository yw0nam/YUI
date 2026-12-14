/** The Motion page: the mouth gain, the idle and express motions, then the motion switch rows. */

import type { Logger } from "../../../../logger";
import { StoreSwitchRow } from "../switches/store-switch-row";
import { ExpressMotionSection } from "./express-motion/express-motion-section";
import type { GainPreview } from "./gain/gain-preview";
import { GainRow } from "./gain/gain-row";
import { IdleMotionSection } from "./idle-motion/idle-motion-section";
import type { MotionPorts } from "./motion-ports";

export interface MotionPageViewProps {
  ports: MotionPorts;
  preview: GainPreview;
  log: Logger;
  /** The presentation signal exists on Windows only. */
  windows: boolean;
  /** Moves on each open; every source is read again. */
  revision: number;
}

export function MotionPageView({ ports, preview, log, windows }: MotionPageViewProps) {
  return (
    <>
      <GainRow lipsync={ports.lipsync} preview={preview} log={log} />
      {ports.idleMotion && <IdleMotionSection {...ports.idleMotion} log={log} />}
      {ports.expressMotion && <ExpressMotionSection {...ports.expressMotion} log={log} />}
      <div className="yui-sec yui-motion-switches">
        <div className="yui-group">
          {ports.gaze ? (
            <StoreSwitchRow
              className="yui-gaze-switch"
              labelKey="gaze.label"
              subKey="gaze.sub"
              ariaKey="gaze.aria"
              store={ports.gaze}
              logKey="gaze_toggle"
              log={log}
            />
          ) : null}
          {ports.toolPanels ? (
            <StoreSwitchRow
              className="yui-tool-panels-switch"
              labelKey="toolPanels.label"
              subKey="toolPanels.sub"
              ariaKey="toolPanels.aria"
              store={ports.toolPanels}
              logKey="tool_panels_toggle"
              log={log}
            />
          ) : null}
          {ports.climb ? (
            <StoreSwitchRow
              className="yui-climb-switch"
              labelKey="climb.label"
              subKey="climb.sub"
              ariaKey="climb.aria"
              store={ports.climb}
              logKey="climb_toggle"
              log={log}
            />
          ) : null}
          {ports.fall ? (
            <StoreSwitchRow
              className="yui-fall-switch"
              labelKey="fall.label"
              subKey="fall.sub"
              ariaKey="fall.aria"
              store={ports.fall}
              logKey="fall_toggle"
              log={log}
            />
          ) : null}
          {ports.entrance ? (
            <StoreSwitchRow
              className="yui-entrance-switch"
              labelKey="entrance.label"
              subKey="entrance.sub"
              ariaKey="entrance.aria"
              store={ports.entrance}
              logKey="entrance_toggle"
              log={log}
            />
          ) : null}
          <StoreSwitchRow
            className="yui-idle-throttle-switch"
            labelKey="perf.idle_label"
            subKey="perf.idle_sub"
            ariaKey="perf.idle_aria"
            store={ports.idleThrottle}
            logKey="idle_throttle_toggle"
            log={log}
          />
          {windows ? (
            <StoreSwitchRow
              className="yui-presentation-switch"
              labelKey="presentation.label"
              subKey="presentation.sub"
              ariaKey="presentation.aria"
              store={ports.stepAsidePresentations}
              logKey="presentation_toggle"
              log={log}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}
