/** The picked company's key: saved on blur or by Check, which asks the company one made-up question. */

import { useLayoutEffect, useRef } from "react";
import { DECISION_PROVIDER_INFO } from "../../../../../settings/noticing/decision-providers";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PasteKeyRow, usePasteKey } from "../../sections/key-entry/paste-key-row";
import { setValue } from "../../sections/set-value/set-value";
import { DECISION_KEY_ID } from "./noticing-focus";
import type { DecisionConnectionView } from "./use-decision-connection";

interface DecisionKeyRowProps {
  connection: DecisionConnectionView;
  /** Saves the address and tells whether a key may be sent to it. */
  confirmAddress(): boolean;
}

export function DecisionKeyRow({ connection, confirmAddress }: DecisionKeyRowProps) {
  const { provider, apiKey, state, edited, editKey, saveKey, check } = connection;
  const paste = usePasteKey();
  const row = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    setValue(paste.inputRef.current, apiKey);
  }, [paste.inputRef, apiKey]);

  async function handleCheck(): Promise<void> {
    paste.clearError();
    if (!confirmAddress()) return;
    if (paste.typedKey() === "") {
      paste.showError("start.need_key");
      return;
    }
    saveKey(paste.typedKey());
    await check();
    // The pill is locked while it checks, which drops the keyboard's place.
    if (document.activeElement === document.body) {
      row.current?.querySelector<HTMLButtonElement>(".yui-key-entry__action")?.focus();
    }
  }

  return (
    <div className="yui-noticing__key" ref={row}>
      <PasteKeyRow
        id={DECISION_KEY_ID}
        labelKey={`noticing.${provider}.key_label`}
        detail={
          <KeyLink url={DECISION_PROVIDER_INFO[provider].keyUrl} labelKey="noticing.key_where" />
        }
        actionKey="noticing.check"
        actionVariant={state === "ok" ? "soft" : "primary"}
        checkingKey="noticing.checking"
        classes={{
          row: state === "refused" && !edited ? "yui-input-row is-invalid" : "yui-input-row",
          checking: "yui-check__checking",
          error: "yui-check__err",
        }}
        inputRef={paste.inputRef}
        busy={state === "checking"}
        error={paste.error}
        onAction={() => void handleCheck()}
        onInput={() => {
          paste.clearError();
          editKey();
        }}
        onBlur={() => saveKey(paste.typedKey())}
      >
        {state === "ok" && !edited ? (
          <p className="yui-noticing__ok yui-check__fade" role="status">
            {DONE_GLYPH}
            <span>{t("noticing.key_ok")}</span>
          </p>
        ) : null}
      </PasteKeyRow>
    </div>
  );
}
