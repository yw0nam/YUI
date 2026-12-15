/** No agent yet: the row that recommends installing an agent, with each agent's guide. */

import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { KeyLink } from "../../sections/key-entry/key-link";

export function NoAgentPath() {
  return (
    <Row className="yui-start__rise" label={t("start.install_title")} sub={t("start.install_note")}>
      <span className="yui-start__guides">
        {AGENT_PRESETS.map((agent) => (
          <KeyLink
            key={agent.id}
            url={agent.agent.installUrl}
            labelKey="start.install_guide"
            vars={{ name: agent.name }}
          />
        ))}
      </span>
    </Row>
  );
}
