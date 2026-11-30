/** A shell command drawn as a command, with its Copy button. */

import { t } from "../../../i18n";
import { copyText } from "./copy-text";

export function CommandLine({ command }: { command: string }) {
  return (
    <div className="yui-start__cmd">
      <code>{command}</code>
      <button
        className="yui-link-btn yui-help-btn"
        type="button"
        onClick={() => void copyText(command)}
      >
        {t("start.copy_command")}
      </button>
    </div>
  );
}
