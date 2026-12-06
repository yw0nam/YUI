/** No agent yet: the row that recommends installing an agent, with each agent's guide, then the free key on request. */

import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { t } from "../../../../../ui/i18n";
import { KeyLink } from "../../sections/key-entry/key-link";
import { FreeKeyRows } from "./free-key-rows";
import type { QuickStart } from "./quick-start";

export function NoAgentPath({
  quick,
  freeOpen,
  onFreeOpen,
}: {
  quick: QuickStart;
  freeOpen: boolean;
  onFreeOpen: () => void;
}) {
  return (
    <>
      <div className="yui-row yui-start__rise">
        <div className="yui-row__main">
          <span className="yui-row__label">{t("start.install_title")}</span>
          <span className="yui-row__sub">{t("start.install_note")}</span>
        </div>
        <span className="yui-start__guides">
          {AGENT_PRESETS.map((agent) => (
            <KeyLink
              key={agent.id}
              url={agent.agent.installUrl}
              labelKey="start.install_guide"
              vars={{ name: agent.name }}
              className="yui-start__key-link"
            />
          ))}
        </span>
      </div>
      {/* The connected free key holds its own key field. */}
      {quick.on ? null : freeOpen ? (
        <FreeKeyRows quick={quick} />
      ) : (
        <div className="yui-row yui-row--action yui-start__rise">
          <button className="yui-link-btn yui-start__free-open" type="button" onClick={onFreeOpen}>
            {t("start.free_open")}
          </button>
        </div>
      )}
    </>
  );
}
