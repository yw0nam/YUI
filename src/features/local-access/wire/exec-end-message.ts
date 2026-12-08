/** The status-label message for one way a yui_exec call ended. */

import { t } from "../../../ui/i18n";
import type { ExecEnd } from "../io/local-tools";

export function execEndMessage(end: ExecEnd): string {
  switch (end.kind) {
    case "failed":
      return t("local_access.exec.failed", { code: end.code });
    case "timed_out":
      return t("local_access.exec.timed_out");
    case "stopped":
      return t("local_access.exec.stopped");
    case "not_run":
      return t("local_access.exec.not_run");
  }
}
