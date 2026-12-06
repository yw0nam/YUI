/** Row 1: which agent, one option per agent preset in table order, then No agent yet; nothing is picked at first. */

import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Segment } from "../../../../../ui/controls/segment";
import { t } from "../../../../../ui/i18n";

/** The No agent yet option's value. */
export const NO_AGENT = "none";

export function ChoiceRow({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <div className="yui-row">
      <div className="yui-row__main">
        <span className="yui-row__label">{t("start.which_agent")}</span>
      </div>
      <Segment
        className="yui-start__choice"
        label={t("start.which_agent")}
        value={value}
        onValueChange={onPick}
        selectOn="activate"
        options={[
          ...AGENT_PRESETS.map((agent) => ({ value: agent.id, label: agent.name })),
          { value: NO_AGENT, label: t("start.agent_none") },
        ]}
      />
    </div>
  );
}
