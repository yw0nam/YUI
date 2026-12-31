/** One field of the server's form: its label over the input, a secret one masked with its reveal toggle. */

import { type Ref, useState } from "react";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { RevealToggle } from "../../sections/key-row/reveal-toggle";

interface ServerFieldProps {
  id: string;
  labelKey: string;
  placeholder?: string;
  value: string;
  onChange(value: string): void;
  secret?: boolean;
  disabled: boolean;
  errorId?: string;
  ref: Ref<HTMLInputElement>;
}

export function ServerField({
  id,
  labelKey,
  placeholder,
  value,
  onChange,
  secret = false,
  disabled,
  errorId,
  ref,
}: ServerFieldProps) {
  const [revealed, setRevealed] = useState(false);
  return (
    <Row className="yui-start__field" htmlFor={id} label={t(labelKey)}>
      <div className={secret ? "yui-input-wrap yui-chatkey__wrap" : "yui-input-wrap"}>
        <input
          ref={ref}
          className={secret ? "yui-ep-input yui-chatkey__input" : "yui-ep-input"}
          id={id}
          type={secret && !revealed ? "password" : "text"}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={errorId ? true : undefined}
          aria-describedby={errorId}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
        {secret ? (
          <RevealToggle
            idPrefix="chatkey"
            revealed={revealed}
            onToggle={() => setRevealed((shown) => !shown)}
          />
        ) : null}
      </div>
    </Row>
  );
}
