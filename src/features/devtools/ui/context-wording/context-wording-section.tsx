/** Editable `client_context` line wording section inside Developer Tools › Advanced Settings. */

import "./context-wording.css";
import {
  CONTEXT_WORDING_FIELDS,
  type ContextWordingSettingsStore,
} from "../../../../settings/backend/context-wording-settings";
import { t } from "../../../../ui/i18n";
import { useSnapshot } from "../../../../ui/use-snapshot/use-snapshot";
import { WordingRow } from "./wording-row";

interface ContextWordingSectionProps {
  contextWordingSettings: ContextWordingSettingsStore;
}

export function ContextWordingSection({ contextWordingSettings }: ContextWordingSectionProps) {
  const overrides = useSnapshot(contextWordingSettings.get, contextWordingSettings.subscribe);
  const hasAnyOverride = Object.keys(overrides).length > 0;
  const triggerFields = CONTEXT_WORDING_FIELDS.filter((field) => field.group === "triggers");
  const statusFields = CONTEXT_WORDING_FIELDS.filter((field) => field.group === "status");

  return (
    <section className="yui-context-wording" aria-labelledby="devtools-wording-heading">
      <div className="yui-context-wording__head">
        <h2 id="devtools-wording-heading" className="devtools-section-title">
          {t("devtools.advanced.wording_heading")}
        </h2>
        {hasAnyOverride && (
          <button
            type="button"
            className="yui-reset"
            onClick={() => contextWordingSettings.resetAll()}
          >
            {t("devtools.advanced.wording_reset_all")}
          </button>
        )}
      </div>
      <p className="yui-context-wording__note">{t("devtools.advanced.wording_note")}</p>

      <h3 className="yui-context-wording__group-title">
        {t("devtools.advanced.wording_group_triggers")}
      </h3>
      <div className="yui-context-wording__group">
        {triggerFields.map((field) => (
          <WordingRow
            key={field.key}
            field={field}
            storedValue={overrides[field.key]}
            onChangeField={contextWordingSettings.setField}
            onResetField={contextWordingSettings.resetField}
          />
        ))}
      </div>

      <h3 className="yui-context-wording__group-title">
        {t("devtools.advanced.wording_group_status")}
      </h3>
      <div className="yui-context-wording__group">
        {statusFields.map((field) => (
          <WordingRow
            key={field.key}
            field={field}
            storedValue={overrides[field.key]}
            onChangeField={contextWordingSettings.setField}
            onResetField={contextWordingSettings.resetField}
          />
        ))}
      </div>
    </section>
  );
}
