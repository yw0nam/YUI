/** One endpoint field row: its label and sub line, the field or the caller's control in its place, and the URL error. */

import { clsx } from "clsx";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { isValidEndpointUrl } from "../../../../../settings/backend/endpoints-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { isImeComposing } from "../../../../../ui/ime/is-ime-composing";
import { ENDPOINT_FIELDS } from "../../constants";
import { registerSearchMatch } from "../../search/settings-search";
import type { EndpointForm } from "./use-field-form";
import "./endpoints-section.css";

/** Enter commits a changed field, as a native change would; an IME's Enter confirms its text instead. */
export function isCommitEnter(e: { key: string; nativeEvent: KeyboardEvent }): boolean {
  return e.key === "Enter" && !isImeComposing(e.nativeEvent);
}

export function EndpointRow<K extends string>({
  field,
  form,
  placeholder,
  subKey = "endpoints.field_sub",
  suggestions = [],
  labelId,
  reason,
  control,
}: {
  field: NoInfer<K>;
  form: EndpointForm<K>;
  /** The bundled default; absent until the config loads. */
  placeholder?: string;
  /** Replaces the generic "leave empty" hint where empty means something specific. */
  subKey?: string;
  /** A datalist: the field offers those values and still takes free text. */
  suggestions?: readonly { value: string; labelKey: string }[];
  labelId?: string;
  /** A line under the sub line. */
  reason?: ReactNode;
  /** Renders in the field's place. */
  control?: ReactNode;
}) {
  const def = ENDPOINT_FIELDS.find((f) => f.key === field)!;
  const value = form.value(field);
  const invalid = def.url && !isValidEndpointUrl(value);
  const [matched, setMatched] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const listId = suggestions.length > 0 ? `yui-ep-list-${field}` : undefined;

  useLayoutEffect(() => {
    const el = row.current;
    return el ? registerSearchMatch(el, setMatched) : undefined;
  }, []);

  return (
    <Row
      className={clsx("yui-input-row", invalid && "is-invalid", matched && "is-match")}
      htmlFor={`yui-ep-${field}`}
      labelId={labelId}
      label={t(def.labelKey)}
      sub={t(subKey)}
      detail={reason}
      data-ep-field={field}
      ref={row}
    >
      <div className="yui-input-wrap">
        {control ?? (
          <input
            className={def.url ? "yui-ep-input yui-ep-input--url" : "yui-ep-input"}
            id={`yui-ep-${field}`}
            type="text"
            spellCheck={false}
            inputMode={def.url ? "url" : "text"}
            autoCapitalize="off"
            autoComplete="off"
            list={listId}
            placeholder={placeholder}
            value={value}
            aria-invalid={def.url ? invalid : undefined}
            onChange={(e) => form.type(field, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (isCommitEnter(e)) form.commitDraft(field);
            }}
            onBlur={() => form.commitDirty()}
          />
        )}
        {listId ? (
          <datalist id={listId}>
            {suggestions.map((s) => (
              <option key={s.value} value={s.value}>
                {t(s.labelKey)}
              </option>
            ))}
          </datalist>
        ) : null}
      </div>
      {def.url ? (
        <p className="yui-input-row__error" id={`yui-ep-err-${field}`} role="status">
          {t("endpoints.url_error")}
        </p>
      ) : null}
    </Row>
  );
}
