/** A shell command drawn as a command, with its Copy button. */

import { Button } from "../../../../../ui/controls/button/button";
import { copyText } from "../../../../../ui/copy-text/copy-text";
import { t } from "../../../../../ui/i18n";

export function CommandLine({ command }: { command: string }) {
  return (
    <div className="yui-agent__cmd">
      <code>{command}</code>
      <Button variant="link" onClick={() => void copyText(command)}>
        {t("start.copy_command")}
      </Button>
    </div>
  );
}
