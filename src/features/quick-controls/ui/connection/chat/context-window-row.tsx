/** The chat context window row: the stored token override beside the configured default. */

import { useSyncExternalStore } from "react";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";

export function ContextWindowRow({
  endpointsSettings,
  placeholder,
}: {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  /** The configured default, shown while the field is empty. */
  placeholder?: string;
}) {
  const stored = useSyncExternalStore(
    endpointsSettings.subscribe,
    () => endpointsSettings.get().chat_model_context_window,
  );
  return (
    <NumberRow
      id="yui-svc-chat-context-window"
      label={t("svc.chat_context_window_label")}
      sub={t("endpoints.field_sub")}
      unit={t("svc.chat_context_window_unit")}
      min={1}
      digits={7}
      placeholder={placeholder}
      value={stored === "" ? null : Number(stored)}
      commit={(next) =>
        endpointsSettings.set({ chat_model_context_window: next === null ? "" : String(next) })
      }
    />
  );
}
