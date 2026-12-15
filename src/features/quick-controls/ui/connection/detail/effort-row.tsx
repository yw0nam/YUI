/** The reasoning-effort row in a section of its own. On WebSocket the segment is disabled with its reason. */

import { useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  type createAgentSettings,
  REASONING_EFFORTS,
  type ReasoningEffort,
} from "../../../../../settings/backend/agent-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Segment } from "../../../../../ui/controls/segment";
import { t } from "../../../../../ui/i18n";
import { SEG_LABEL_KEYS } from "../../constants";
import { WebSocketReason } from "../../sections/websocket-reason/websocket-reason";

export function EffortRow({
  agentSettings,
  webSocket,
  log,
}: {
  agentSettings: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "setReasoningEffort"
  >;
  /** WebSocket chat is the effective mode. */
  webSocket: boolean;
  log: Logger;
}) {
  const effort = useSyncExternalStore(
    agentSettings.subscribe,
    () => agentSettings.current().reasoning_effort,
  );
  return (
    <div className="yui-sec">
      <div className="yui-group">
        <Row
          label={t("reasoning.label")}
          sub={t("reasoning.sub")}
          detail={<WebSocketReason reasonKey="websocket.reason_effort" hidden={!webSocket} />}
        >
          <Segment<ReasoningEffort>
            className="yui-effort-seg"
            label={t("reasoning.label")}
            options={REASONING_EFFORTS.map((e) => ({ value: e, label: t(SEG_LABEL_KEYS[e]) }))}
            value={effort}
            disabled={webSocket}
            onValueChange={(next) => {
              agentSettings.setReasoningEffort(next);
              log.info("reasoning_effort_change", { effort: next });
            }}
          />
        </Row>
      </div>
    </div>
  );
}
