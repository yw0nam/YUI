/** The address row of a provider that needs one; it is saved on blur, and only when a key may be sent to it. */

import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { isValidDecisionAddress } from "../../../../../io/decision/decision-client";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../../sections/set-value/set-value";

export interface AddressRowHandle {
  /** Saves the field and tells whether it holds a usable address; focuses the field when it does not. */
  confirm(): boolean;
}

interface AddressRowProps {
  address: string;
  busy: boolean;
  onSave(address: string): void;
  handle: Ref<AddressRowHandle>;
}

export function AddressRow({ address, busy, onSave, handle }: AddressRowProps) {
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);

  useLayoutEffect(() => {
    setValue(input.current, address);
  }, [address]);

  function save(): boolean {
    const typed = input.current?.value.trim() ?? "";
    const usable = isValidDecisionAddress(typed);
    setInvalid(typed !== "" && !usable);
    if (usable || typed === "") onSave(typed);
    return usable;
  }

  useImperativeHandle(handle, () => ({
    confirm(): boolean {
      const usable = save();
      if (!usable) {
        setInvalid(true);
        input.current?.focus();
      }
      return usable;
    },
  }));

  return (
    <Row
      className={`yui-input-row yui-key-entry__paste${invalid ? " is-invalid" : ""}`}
      htmlFor="yui-decision-address"
      label={t("noticing.address_label")}
      sub={t("noticing.address_sub")}
    >
      <div className="yui-input-wrap yui-chatkey__wrap">
        <input
          ref={input}
          className="yui-ep-input"
          id="yui-decision-address"
          type="text"
          inputMode="url"
          placeholder="https://….maas.aliyuncs.com"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={invalid}
          disabled={busy}
          onInput={() => setInvalid(false)}
          onBlur={save}
        />
      </div>
      <p className="yui-input-row__error">{t("noticing.address_error")}</p>
    </Row>
  );
}
