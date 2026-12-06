/** The Advanced panel: the context-window limit, saved to the endpoints store when committed. */

import { useSyncExternalStore } from "react";
import type { ContextWordingSettingsStore } from "../../../settings/backend/context-wording-settings";
import type { createEndpointsSettings } from "../../../settings/backend/endpoints-settings";
import { NumberField } from "../../../ui/controls/number-field";
import { t } from "../../../ui/i18n";
import { ContextWordingSection } from "./context-wording/context-wording-section";

const CONTEXT_WINDOW_ID = "devtools-context-window";

interface AdvancedSettingsProps {
  endpoints: ReturnType<typeof createEndpointsSettings>;
  contextWordingSettings: ContextWordingSettingsStore;
  /** The configured value, shown while the field is empty. */
  defaultContextWindow?: number;
}

export function AdvancedSettings({
  endpoints,
  contextWordingSettings,
  defaultContextWindow,
}: AdvancedSettingsProps) {
  const stored = useSyncExternalStore(
    endpoints.subscribe,
    () => endpoints.get().chat_model_context_window,
  );
  return (
    <>
      <h2 className="devtools-section-title">{t("devtools.advanced.limits")}</h2>
      <div className="yui-row">
        <div className="yui-row__main">
          <label className="yui-row__label" htmlFor={CONTEXT_WINDOW_ID}>
            {t("devtools.advanced.context_window_label")}
          </label>
          <span className="yui-row__sub">{t("devtools.advanced.context_window_sub")}</span>
        </div>
        <NumberField
          id={CONTEXT_WINDOW_ID}
          value={stored === "" ? null : Number(stored)}
          min={1}
          placeholder={
            defaultContextWindow?.toString() ?? t("devtools.advanced.context_window_default")
          }
          onCommit={(next) =>
            endpoints.set({ chat_model_context_window: next === null ? "" : String(next) })
          }
        />
      </div>
      <ContextWordingSection contextWordingSettings={contextWordingSettings} />
    </>
  );
}
