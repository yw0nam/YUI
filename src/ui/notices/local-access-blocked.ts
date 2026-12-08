/** The status label's notice after the OS refuses a folder the local tools asked for. */

import { isMacOS } from "../../tauri-env";
import type { TurnNotice } from "../chips/turn-notice";
import { t } from "../i18n";

export function localAccessBlockedNotice(openPane?: () => void): TurnNotice {
  return {
    message: t(isMacOS() ? "local_access.os_blocked" : "local_access.os_blocked_other"),
    ...(openPane ? { action: { label: t("local_access.open_privacy"), onClick: openPane } } : {}),
  };
}
