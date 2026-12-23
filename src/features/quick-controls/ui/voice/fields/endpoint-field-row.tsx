/** One endpoint field row inside an opened service row: its label, field, optional suggestions and URL error. */

import { clsx } from "clsx";
import { useLayoutEffect, useRef, useState } from "react";
import { isValidEndpointUrl } from "../../../../../settings/backend/endpoints-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { registerSearchMatch } from "../../search/settings-search";

export interface EndpointFieldRowProps {
  /** The endpoint key, stamped as `data-ep-field` for search and focus links. */
  field: string;
  /** The input's id. */
  id: string;
  label: string;
  value: string;
  placeholder: string;
  /** A URL is validated and shows its error line. */
  url?: boolean;
  /** A datalist: the field offers those values and still takes free text. */
  suggestions?: readonly { value: string; labelKey: string }[];
  onChange(value: string): void;
  /** Enter commits the draft. */
  onCommit(): void;
  onBlur(): void;
}

export function EndpointFieldRow({
  field,
  id,
  label,
  value,
  placeholder,
  url,
  suggestions = [],
  onChange,
  onCommit,
  onBlur,
}: EndpointFieldRowProps) {
  const invalid = Boolean(url) && !isValidEndpointUrl(value);
  const listId = suggestions.length > 0 ? `yui-ep-list-${field}` : undefined;
  const [matched, setMatched] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = row.current;
    return el ? registerSearchMatch(el, setMatched) : undefined;
  }, []);
  return (
    <Row
      ref={row}
      className={clsx("yui-input-row", invalid && "is-invalid", matched && "is-match")}
      htmlFor={id}
      label={label}
      data-ep-field={field}
    >
      <div className="yui-input-wrap">
        <input
          className={url ? "yui-ep-input yui-ep-input--url" : "yui-ep-input"}
          id={id}
          type="text"
          spellCheck={false}
          inputMode={url ? "url" : "text"}
          autoCapitalize="off"
          autoComplete="off"
          list={listId}
          placeholder={placeholder}
          value={value}
          aria-invalid={url ? invalid : undefined}
          onChange={(e) => onChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
              onCommit();
            }
          }}
          onBlur={onBlur}
        />
      </div>
      {url ? (
        <p className="yui-input-row__error" id={`yui-ep-err-${field}`} role="status">
          {t("endpoints.url_error")}
        </p>
      ) : null}
      {listId ? (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s.value} value={s.value}>
              {t(s.labelKey)}
            </option>
          ))}
        </datalist>
      ) : null}
    </Row>
  );
}
