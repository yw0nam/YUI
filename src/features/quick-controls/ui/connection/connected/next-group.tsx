/** The connected state's Next group: give her a voice, learn the controls, and, where no agent is connected, connect one. */

import type { GuideKey } from "../../../../../contract";
import { t } from "../../../../../ui/i18n";

function NextRow({
  label,
  sub,
  action,
  onClick,
}: {
  label: string;
  sub: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <div className="yui-row">
      <div className="yui-row__main">
        <span className="yui-row__label">{label}</span>
        <span className="yui-row__sub">{sub}</span>
      </div>
      <button className="yui-link-btn yui-help-btn" type="button" onClick={onClick}>
        {action}
      </button>
    </div>
  );
}

export function NextGroup({
  openVoice,
  onGuide,
  connectAgent,
}: {
  openVoice?: () => void;
  onGuide?: (guide: GuideKey, text: string) => void;
  /** Present where the connection is no agent: shows the first row again. */
  connectAgent?: () => void;
}) {
  return (
    <div className="yui-sec yui-start__next">
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{t("start.next_title")}</h2>
      </div>
      <div className="yui-group">
        <NextRow
          label={t("tabs.voice")}
          sub={t("start.voice_server_note")}
          action={t("start.give_voice")}
          onClick={() => openVoice?.()}
        />
        <NextRow
          label={t("help.controls.label")}
          sub={t("help.controls.sub")}
          action={t("help.ask")}
          onClick={() => onGuide?.("controls", t("help.controls.request"))}
        />
        {connectAgent ? (
          <NextRow
            label={t("start.run_agent")}
            sub={t("start.run_agent_sub")}
            action={t("start.connect_agent")}
            onClick={connectAgent}
          />
        ) : null}
      </div>
    </div>
  );
}
