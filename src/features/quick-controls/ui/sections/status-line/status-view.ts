/**
 * The status line's view and the one view for a read with no usable answer — pure, no DOM.
 */

import type { ServerFailure } from "../../../../../io/chat/models/server-check";
import { t } from "../../../../../ui/i18n";

export interface StatusView {
  text: string;
  /** Dot classes to wear; empty leaves the dot grey. */
  dot: readonly string[];
  /** The action button's label; absent hides the button. */
  action?: string;
}

/** The one view for a read with no usable answer — Reconnect on the two states worth retrying. */
export function failureView(
  result: Extract<ServerFailure, { kind: "unreachable" | "timeout" | "refused" | "http" }>,
  host: string,
): StatusView {
  switch (result.kind) {
    case "unreachable":
      return {
        text: t("svc.chat_models_unreachable", { host }),
        dot: ["is-failed"],
        action: t("svc.chat_status_reconnect"),
      };
    case "timeout":
      return {
        text: t("svc.chat_models_timeout", { host }),
        dot: ["is-failed"],
        action: t("svc.chat_status_reconnect"),
      };
    case "refused":
      return { text: t("svc.chat_models_refused"), dot: ["is-failed"] };
    case "http":
      return { text: t("svc.chat_models_http", { status: result.status }), dot: ["is-failed"] };
  }
}
