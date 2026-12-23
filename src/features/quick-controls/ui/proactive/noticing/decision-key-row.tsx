/** The picked provider's key: saved on blur or by Check, which asks the provider one made-up question. */

import { useLayoutEffect, useRef, useState } from "react";
import { KeyLink } from "../../sections/key-entry/key-link";
import { PasteKeyRow, usePasteKey } from "../../sections/key-entry/paste-key-row";
import { setValue } from "../../sections/set-value/set-value";
import { KeyResult } from "./key-result";
import { PROVIDER_INFO } from "./providers";
import type { DecisionConnectionView } from "./use-decision-connection";

export const DECISION_KEY_ID = "yui-decision-key";

interface DecisionKeyRowProps {
  connection: DecisionConnectionView;
  enabled: boolean;
  remembering: boolean;
  /** Saves the address and tells whether a key may be sent to it. */
  confirmAddress(): boolean;
}

export function DecisionKeyRow({
  connection,
  enabled,
  remembering,
  confirmAddress,
}: DecisionKeyRowProps) {
  const { provider, apiKey, state, saveKey, check } = connection;
  const paste = usePasteKey();
  // The typed key is not the saved one, so the saved one's result says nothing about it.
  const [edited, setEdited] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const busy = state === "checking";
  const failed = state === "refused";

  useLayoutEffect(() => {
    setValue(paste.inputRef.current, apiKey);
  }, [paste.inputRef, apiKey]);

  function save(): void {
    setEdited(false);
    saveKey(paste.typedKey());
  }

  async function handleCheck(): Promise<void> {
    paste.clearError();
    if (!confirmAddress()) return;
    if (paste.typedKey() === "") {
      paste.showError("start.need_key");
      return;
    }
    save();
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
        detail={<KeyLink url={PROVIDER_INFO[provider].keyUrl} labelKey="noticing.key_where" />}
        actionKey={failed || state === "unreachable" ? "noticing.check_again" : "noticing.check"}
        checkingKey="noticing.checking"
        classes={{
          row: failed && !edited ? "yui-input-row is-invalid" : "yui-input-row",
          checking: "yui-check__checking",
          error: "yui-check__err",
        }}
        inputRef={paste.inputRef}
        busy={busy}
        error={paste.error}
        onAction={() => void handleCheck()}
        onInput={() => {
          paste.clearError();
          setEdited(true);
        }}
        onBlur={save}
      >
        {edited ? null : (
          <KeyResult
            connection={connection}
            enabled={enabled}
            remembering={remembering}
            onOtherKey={() => paste.inputRef.current?.select()}
          />
        )}
      </PasteKeyRow>
    </div>
  );
}
