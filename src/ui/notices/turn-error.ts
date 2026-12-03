/** A failed turn's reason → its message, its next step, and the surface that shows it. */

import type { TurnErrorDetail, TurnFailure } from "../../dispatcher/backend/backend-caller";
import type { UserTurnSource } from "../../dispatcher/core/classify";
import type { InputErrorAction } from "../../io/bridge/message/message-remote";
import type { SettingsFocus, SettingsPage } from "../../settings/panels/settings-pages";
import { t } from "../i18n";

/** Rendered server-message budget — one line, cut with an ellipsis past this. */
const SERVER_MESSAGE_MAX_CHARS = 200;

/** Server error text → one line of at most 200 characters, ending with an ellipsis when cut. */
function collapseServerMessage(message: string): string {
  const oneLine = message.replace(/\s+/g, " ").trim();
  return oneLine.length > SERVER_MESSAGE_MAX_CHARS
    ? `${oneLine.slice(0, SERVER_MESSAGE_MAX_CHARS - 1)}…`
    : oneLine;
}

export function turnErrorMessage(
  reason: TurnFailure,
  detail?: TurnErrorDetail,
): string | undefined {
  switch (reason) {
    case "not_configured":
      return t("input.error_not_configured");
    case "http_4xx_drop":
      return t("input.error_auth");
    case "network_drop":
      if (detail?.status === 429) return t("input.error_rate_limit");
      if (detail) {
        // One application collapses the message's newlines AND keeps the whole rendered
        // line (status included) inside the 200-character budget.
        return collapseServerMessage(
          detail.status === undefined
            ? detail.message
            : t("input.error_http", { status: detail.status, message: detail.message }),
        );
      }
      return t("input.error_network");
    case "network_stall":
      return t("input.error_stall");
    case "parse_error":
      return t("input.error_parse");
    case "skill_too_large":
      return t("input.error_skill_too_large", { kb: Math.ceil((detail?.bytes ?? 0) / 1024) });
    default:
      return undefined;
  }
}

export type FailureAction =
  | "connect"
  | "change_key"
  | "check_connection"
  | "stop_starting"
  | "retry";

const ACTION_LABEL_KEY: Record<Exclude<FailureAction, "retry">, string> = {
  connect: "hint.setup_action",
  change_key: "input.action_change_key",
  check_connection: "input.action_check_connection",
  stop_starting: "input.action_stop_starting",
};

/** The next step a failed turn offers: open the key entry, check the connection, stop starting, or resend. */
export function failureAction(
  reason: TurnFailure,
  detail?: TurnErrorDetail,
  opts?: { canStopStarting?: boolean },
): FailureAction | undefined {
  switch (reason) {
    case "not_configured":
      return "connect";
    case "http_4xx_drop":
      return "change_key";
    case "network_drop": {
      const status = detail?.status;
      if (status === 429) return opts?.canStopStarting ? "stop_starting" : undefined;
      if (status === undefined || (status >= 500 && status < 600)) return "retry";
      return status >= 400 && status < 500 ? "check_connection" : undefined;
    }
    case "network_stall":
      return "retry";
    default:
      return undefined;
  }
}

/** The button of a keyed action, which opens the key entry or stops self-started turns; retry is the composer's own, so it has none. */
export function fixAction(
  action: FailureAction | undefined,
  openSettings?: (tab: SettingsPage, focus?: SettingsFocus) => void,
  onStopStarting?: () => void,
): InputErrorAction | undefined {
  if (action === "stop_starting") {
    return onStopStarting
      ? { label: t(ACTION_LABEL_KEY.stop_starting), onClick: onStopStarting }
      : undefined;
  }
  if (!openSettings || !action || action === "retry") return undefined;
  return {
    label: t(ACTION_LABEL_KEY[action]),
    onClick: () => (action === "connect" ? openSettings("conn") : openSettings("conn", "chat_key")),
  };
}

type TurnFailureAction =
  | { kind: "show_input_error" }
  | { kind: "voice_error" }
  | { kind: "notice" };

/**
 * Routes a classified user-turn failure to the UI surface it belongs to. Routes by
 * `source` (which trigger actually failed), not by the input form's CURRENT open
 * state alone — a typed turn dismissed with Escape mid-flight must not get
 * misrouted to the voice error just because the form happens to be closed by
 * the time the failure arrives.
 *  - text + input open   -> the inline input error.
 *  - text + input closed -> a notice on the status label (the closed input dropped the text).
 *  - voice                -> the status label's voice error state, and a notice beside it.
 */
export function routeTurnFailure(source: UserTurnSource, isInputOpen: boolean): TurnFailureAction {
  if (source === "voice") return { kind: "voice_error" };
  return isInputOpen ? { kind: "show_input_error" } : { kind: "notice" };
}
