/** The free key's rows under No agent yet: what is sent, the key page, the paste row, and the daily limit. */

import { GEMINI_PRESET } from "../../../../../settings/backend/chat-provider-presets";
import { t } from "../../../../../ui/i18n";
import { GEMINI_KEY_URL } from "../../constants";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PasteGeminiKey } from "./paste-gemini-key";
import type { QuickStart } from "./quick-start";

function FactRow({ labelKey, subKey }: { labelKey: string; subKey: string }) {
  return (
    <div className="yui-row yui-start__rise">
      <div className="yui-row__main">
        <span className="yui-row__label">{t(labelKey)}</span>
        <span className="yui-row__sub">{t(subKey)}</span>
      </div>
    </div>
  );
}

export function FreeKeyRows({ quick }: { quick: QuickStart }) {
  return (
    <>
      {quick.url !== "" && quick.url !== GEMINI_PRESET.url ? (
        <div className="yui-row yui-start__rise">
          <p className="yui-start__own">{t("start.own_note")}</p>
        </div>
      ) : null}
      <FactRow labelKey="start.send_label" subKey="start.send_sub" />
      <div className="yui-row yui-start__make yui-start__rise">
        <div className="yui-row__main">
          <span className="yui-row__label">{t("start.make_label")}</span>
          <span className="yui-row__sub">{t("start.make_sub")}</span>
        </div>
        <KeyLink url={GEMINI_KEY_URL} labelKey="start.make_link" className="yui-start__key-link" />
      </div>
      <PasteGeminiKey quick={quick} />
      <FactRow labelKey="start.limit_label" subKey="start.limit_sub" />
    </>
  );
}
