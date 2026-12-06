/** The free key's paste row: the Gemini key field, its Connect, and its lines. */

import { t } from "../../../../../ui/i18n";
import { GEMINI_KEY_URL } from "../../constants";
import { PasteKeyRow } from "../../sections/key-entry/paste-key-row";
import type { QuickStart } from "./quick-start";

export function PasteGeminiKey({ quick, hidden }: { quick: QuickStart; hidden?: boolean }) {
  return (
    <PasteKeyRow
      id="yui-start-key"
      labelKey="start.paste_label"
      actionKey="start.connect"
      checkingKey="start.checking"
      keyUrl={GEMINI_KEY_URL}
      classes={{
        row: "yui-start__paste",
        action: "yui-start__connect",
        checking: "yui-check__checking",
        error: "yui-check__err",
        reopen: "yui-start__reopen",
      }}
      inputRef={quick.paste.inputRef}
      busy={quick.reading}
      error={quick.paste.error}
      hidden={hidden}
      onAction={quick.connect}
    >
      <p className="yui-start__key-ok" role="status" hidden={!quick.view.keyOk}>
        {t("start.key_ok")}
      </p>
    </PasteKeyRow>
  );
}
