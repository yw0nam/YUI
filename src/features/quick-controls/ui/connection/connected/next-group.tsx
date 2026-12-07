/** The connected state's Next group: give her a voice, learn the controls, and, where no agent is connected, connect one. */

import type { GuideKey } from "../../../../../contract";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { SectionHead } from "../../sections/section-head/section-head";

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
    <Row label={label} sub={sub}>
      <button className="yui-link-btn yui-help-btn" type="button" onClick={onClick}>
        {action}
      </button>
    </Row>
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
    <div className="yui-sec yui-connected__next">
      <SectionHead title={t("start.next_title")} />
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
