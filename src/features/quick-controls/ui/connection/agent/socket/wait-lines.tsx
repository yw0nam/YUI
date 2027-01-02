/** The lines under a socket agent's key row: waiting, slow with its actions, or the refused key. */

import type { AgentPreset } from "../../../../../../settings/backend/chat-provider-presets";
import { Button } from "../../../../../../ui/controls/button/button";
import { useCopyText } from "../../../../../../ui/copy-text/use-copy-text";
import { t } from "../../../../../../ui/i18n";
import { AgentError } from "../agent-error";
import { slowReport } from "../setup-prompt";
import type { SocketWait } from "./socket-wait";

type Line = NonNullable<ReturnType<SocketWait["line"]>>;

function ActionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="link" onClick={onClick}>
      {label}
    </Button>
  );
}

export function WaitLines({
  agent,
  url,
  vars,
  line,
  wait,
}: {
  agent: AgentPreset;
  url: string;
  vars: { name: string; host: string };
  /** Null draws nothing; undefined is a panel with no wait. */
  line: Line | null | undefined;
  /** Null where the panel has no WebSocket port: the character's window is not open. */
  wait: SocketWait | null;
}) {
  const copy = useCopyText();
  if (line === null) return null;
  if (wait === null) {
    return (
      <p className="yui-check__checking yui-agent__wait">
        <span className="yui-agent__wait-text">{t("start.agent_opens_later", vars)}</span>
      </p>
    );
  }
  if (line === "refused") {
    return (
      <AgentError line={t("start.agent_key_refused", vars)} help={t("start.print_key_again")} />
    );
  }
  if (line === "slow") {
    return (
      <>
        <p className="yui-check__checking yui-agent__wait" role="status">
          <i className="yui-check__dot is-still" />
          <span className="yui-agent__wait-text">{t("start.agent_not_yet", vars)}</span>
          <ActionButton label={t("start.try_again")} onClick={wait.retry} />
        </p>
        <p className="yui-check__checking yui-agent__wait yui-check__fade">
          <span className="yui-agent__wait-text">{t("start.agent_slow")}</span>
          <ActionButton
            label={t("start.copy_for_agent")}
            onClick={() => void copy.copy(slowReport(agent, __APP_VERSION__, url))}
          />
        </p>
        {copy.shown === null ? null : <p className="yui-agent__copy-text">{copy.shown}</p>}
      </>
    );
  }
  return (
    <p className="yui-check__checking yui-agent__wait" role="status">
      <i className="yui-check__dot" />
      <span className="yui-agent__wait-text">{t("start.agent_waiting", vars)}</span>
    </p>
  );
}
