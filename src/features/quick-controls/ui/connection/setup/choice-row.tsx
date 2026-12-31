/** Who to connect with: one card per agent preset in table order, then No agent yet; nothing is picked at first. */

import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Segment } from "../../../../../ui/controls/segment";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import type { IconName } from "../../../../../ui/glyph/icon/icon-art";
import { t } from "../../../../../ui/i18n";
import "./setup.css";

/** The No agent yet option's value. */
export const NO_AGENT = "none";

interface ChoiceRowProps {
  value: string;
  onPick(id: string): void;
}

const card = (value: string, icon: IconName, name: string) => ({
  value,
  label: (
    <>
      <Icon name={icon} size={34} />
      <span>{name}</span>
    </>
  ),
});

export function ChoiceRow({ value, onPick }: ChoiceRowProps) {
  return (
    <Segment
      className="yui-setup__choice"
      label={t("start.which_agent")}
      value={value}
      onValueChange={onPick}
      selectOn="activate"
      options={[
        ...AGENT_PRESETS.map((agent) => card(agent.id, "agent", agent.name)),
        card(NO_AGENT, "conn", t("start.agent_none")),
      ]}
    />
  );
}
