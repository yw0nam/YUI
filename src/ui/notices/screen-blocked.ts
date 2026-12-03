/** The status label's notice after macOS refuses a screen capture for lack of permission. */

import type { TurnNotice } from "../chips/turn-notice";
import { t } from "../i18n";

export function screenBlockedNotice(openPane?: () => void): TurnNotice {
  return {
    message: t("capture.blocked"),
    ...(openPane
      ? { action: { label: t("capture.action_screen_settings"), onClick: openPane } }
      : {}),
  };
}
