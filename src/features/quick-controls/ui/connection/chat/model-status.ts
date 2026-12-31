/** Maps the model-list read to the connection row's status and the model field's note — pure, no DOM. */

import type { ModelListResult } from "../../../../../io/http/reader";
import { t } from "../../../../../ui/i18n";
import { failureView, type StatusView } from "../../sections/status-line/status-view";

export type ModelStatusPhase = { phase: "reading" } | { phase: "done"; result: ModelListResult };

/** The connection's status: the server answered, or why not. */
export function serverStatusView(
  phase: ModelStatusPhase | null,
  o: { host: string; model: string },
): StatusView {
  if (phase === null) return { text: o.host, dot: [] };
  if (phase.phase === "reading") {
    return { text: t("svc.chat_status_connecting"), dot: ["is-waiting", "is-busy"] };
  }
  const { result } = phase;
  switch (result.kind) {
    case "ok":
    case "no_list":
    case "malformed": {
      const connected = t("svc.server_connected", { host: o.host });
      return { text: o.model ? `${connected} · ${o.model}` : connected, dot: ["is-ready"] };
    }
    case "unreachable":
    case "timeout":
    case "refused":
    case "http":
      return failureView(result, o.host);
  }
}

/** What the model field has to say about its name; null when the server lists it, or nothing was read. */
export function modelNote(phase: ModelStatusPhase | null, model: string): string | null {
  if (phase?.phase !== "done") return null;
  const { result } = phase;
  if (result.kind === "no_list") return t("svc.chat_models_no_list");
  if (result.kind === "malformed") return t("svc.chat_models_malformed");
  if (result.kind !== "ok") return null;
  if (model === "") return t("svc.chat_models_pick", { n: result.ids.length });
  const listed = isListed(result.ids, model);
  // No model name in the text — a constant string is announced once while typing.
  return listed ? null : t("svc.chat_models_absent");
}

/** The server lists the model, under its name or a tag of it. */
export const isListed = (ids: readonly string[], model: string): boolean =>
  ids.some((id) => id === model || id.startsWith(`${model}:`));
