/** How long the model thinks before it answers, on Chat Completions. */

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

export interface EffortRowProps {
  agentSettings: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "setReasoningEffort"
  >;
  log: Logger;
}

export function EffortRow({ agentSettings, log }: EffortRowProps) {
  const effort = useSyncExternalStore(
    agentSettings.subscribe,
    () => agentSettings.current().reasoning_effort,
  );
  return (
    <Row label={t("reasoning.label")}>
      <Segment<ReasoningEffort>
        className="yui-effort-seg"
        label={t("reasoning.label")}
        options={REASONING_EFFORTS.map((e) => ({ value: e, label: t(SEG_LABEL_KEYS[e]) }))}
        value={effort}
        onValueChange={(next) => {
          agentSettings.setReasoningEffort(next);
          log.info("reasoning_effort_change", { effort: next });
        }}
      />
    </Row>
  );
}
