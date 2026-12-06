/** The connected free key: the row naming Google Gemini with Change, and the key field Change or a refused key opens. */

import { GEMINI_PRESET } from "../../../../../settings/backend/chat-provider-presets";
import { t } from "../../../../../ui/i18n";
import { GEMINI_KEY_URL } from "../../constants";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PasteGeminiKey } from "./paste-gemini-key";
import type { QuickStart } from "./quick-start";

export function GeminiRows({ quick }: { quick: QuickStart }) {
  const { view } = quick;
  return (
    <>
      <div className="yui-row">
        <div className="yui-row__main">
          <span className="yui-row__label">{GEMINI_PRESET.name}</span>
          <span className="yui-row__sub">{t("start.key_sub")}</span>
        </div>
        <button
          className="yui-link-btn yui-help-btn"
          type="button"
          hidden={!view.replaceButton}
          onClick={quick.change}
        >
          {t("start.agent_change")}
        </button>
      </div>
      <div className="yui-row yui-start__make" hidden={!view.makeRow}>
        <div className="yui-row__main">
          <span className="yui-row__label">{t("start.make_label")}</span>
          <span className="yui-row__sub">{t("start.make_sub")}</span>
        </div>
        <KeyLink url={GEMINI_KEY_URL} labelKey="start.make_link" className="yui-start__key-link" />
      </div>
      <PasteGeminiKey quick={quick} hidden={!view.paste} />
    </>
  );
}
