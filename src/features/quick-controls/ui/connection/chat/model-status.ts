/**
 * Maps the model-list read's phase plus the model text to the status line's view — pure, no DOM.
 */

import type { ModelListResult } from "../../../../../io/chat/models/reader";
import { t } from "../../../../../ui/i18n";
import { failureView, type StatusView } from "../../sections/status-line/status-view";

export type ModelStatusPhase = { phase: "reading" } | { phase: "done"; result: ModelListResult };

export function modelStatusView(input: {
  phase: ModelStatusPhase;
  /** The model field's committed value; empty falls back to defaultModel. */
  typedModel: string;
  defaultModel?: string;
  host: string;
}): StatusView {
  const { phase, typedModel, defaultModel, host } = input;
  if (phase.phase === "reading") {
    return { text: t("svc.chat_models_reading"), dot: ["is-waiting", "is-busy"] };
  }
  const result = phase.result;
  switch (result.kind) {
    case "ok": {
      const model = typedModel !== "" ? typedModel : (defaultModel ?? "");
      if (model === "") {
        return { text: t("svc.chat_models_pick", { n: result.ids.length }), dot: ["is-waiting"] };
      }
      const present = result.ids.some((id) => id === model || id.startsWith(`${model}:`));
      if (present) {
        return { text: t("svc.chat_models_read", { n: result.ids.length }), dot: ["is-ready"] };
      }
      // No model name in the text — a constant string is announced once while typing.
      return { text: t("svc.chat_models_absent"), dot: [] };
    }
    case "unreachable":
    case "timeout":
    case "refused":
    case "http":
      return failureView(result, host);
    case "no_list":
      return { text: t("svc.chat_models_no_list"), dot: [] };
    case "malformed":
      return { text: t("svc.chat_models_malformed"), dot: ["is-failed"] };
  }
}
