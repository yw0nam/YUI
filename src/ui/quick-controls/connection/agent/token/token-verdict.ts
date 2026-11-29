/** What a Responses probe's answer means: for a token's Connect, and for the token agent's status line. */

import type { ResponsesProbeResult } from "../../../../../io/chat/models/responses-probe";
import { t } from "../../../../i18n";
import { failureView, type StatusView } from "../../../sections/status-line/status-view";

export type TokenVerdict =
  | { kind: "accepted" }
  | { kind: "refused" }
  /** `line` is what the error line says; `copied` is what Copy error copies. */
  | { kind: "failed"; line: string; copied: string };

// The empty request's answer from an endpoint that took the token: a 400 with an error object.
const accepted = (r: ResponsesProbeResult): boolean =>
  r.kind === "http" && r.status === 400 && r.errorObject;
const refused = (r: ResponsesProbeResult): boolean =>
  r.kind === "http" && (r.status === 401 || r.status === 403);

export function tokenVerdict(result: ResponsesProbeResult, host: string): TokenVerdict {
  if (accepted(result)) return { kind: "accepted" };
  if (refused(result)) return { kind: "refused" };
  if (result.kind !== "http") {
    const line = failureView(result, host).text;
    return { kind: "failed", line, copied: line };
  }
  const copied = `${result.status} ${result.text}`.trim();
  return {
    kind: "failed",
    line: result.status === 404 ? t("start.endpoint_off") : copied,
    copied,
  };
}

/** The status line under a connected token agent's row; every failure offers Reconnect. */
export function tokenStatusView(result: ResponsesProbeResult, host: string): StatusView {
  if (accepted(result)) return { text: t("svc.server_connected", { host }), dot: ["is-ready"] };
  const failure = refused(result)
    ? failureView({ kind: "refused" }, host)
    : result.kind === "http"
      ? failureView({ kind: "http", status: result.status }, host)
      : failureView(result, host);
  return { ...failure, action: t("svc.chat_status_reconnect") };
}
