/**
 * The path of an agent that connects over the push socket: the prompt row, whose Copy prompt writes
 * the connection with its key, then the line that follows this attempt's socket.
 */

import { useRef } from "react";
import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import { t } from "../../../../i18n";
import { type AgentPreset, agentUrl } from "../../../constants";
import { hostOf } from "../../../sections/server-line/host";
import type { AgentDeps } from "../agent-deps";
import { AgentError } from "../agent-error";
import { useCopyText } from "../copy-text";
import { PromptRow } from "../prompt-row";
import { ReplacesLine } from "../replaces-line";
import { setupPrompt, slowReport } from "../setup-prompt";
import { type SocketChange, writeSocketConnection } from "./socket-connection";
import type { SocketWait } from "./socket-wait";

function ActionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="yui-link-btn yui-help-btn" type="button" onClick={onClick}>
      {label}
    </button>
  );
}

export function SocketPath({
  agent,
  deps,
  urlInUse,
  written,
  replaces,
  wait,
  pushState,
}: {
  agent: AgentPreset;
  deps: Pick<AgentDeps, "endpointsSettings" | "chatKeySettings">;
  /** The chat address in effect before Copy prompt writes. */
  urlInUse: string;
  /** The stores hold this agent's connection with an address that parses: the line follows its socket. */
  written: boolean;
  replaces: boolean;
  /** Null where the panel has no push port: the character's window is not open. */
  wait: SocketWait | null;
  pushState: PushSocketState | undefined;
}) {
  // A push connection already written keeps its address; the preset's is the one a first write uses.
  const url = written ? urlInUse : agentUrl(agent);
  const vars = { name: agent.name, host: hostOf(url) };
  const copy = useCopyText();
  // The write the last prompt made; its wait starts once the copy has answered.
  const lastChange = useRef<SocketChange>("none");
  const makePrompt = (): string => {
    const { key, change } = writeSocketConnection(deps, url, urlInUse);
    lastChange.current = change;
    return setupPrompt(agent, { version: __APP_VERSION__, key, url });
  };
  const afterCopy = (copied: boolean): void => wait?.start(url, lastChange.current, copied);
  const line = wait?.line(pushState, url);
  const copied = copy.shown === null ? null : <p className="yui-start__copy-text">{copy.shown}</p>;

  return (
    <>
      <PromptRow agent={agent} makePrompt={makePrompt} onCopied={afterCopy} />
      {replaces ? <ReplacesLine name={agent.name} /> : null}
      {!written || line === null ? null : wait === null ? (
        <div className="yui-row">
          <p className="yui-start__checking yui-start__wait">
            <span className="yui-start__wait-text">{t("start.agent_opens_later", vars)}</span>
          </p>
        </div>
      ) : line === "refused" ? (
        <div className="yui-row">
          <AgentError line={t("start.agent_key_refused", vars)}>
            {" "}
            <ActionButton
              label={t("start.copy_prompt")}
              onClick={async () => afterCopy(await copy.copy(makePrompt()))}
            />
            <ActionButton label={t("svc.chat_status_reconnect")} onClick={wait.retry} />
          </AgentError>
          {copied}
        </div>
      ) : line === "slow" ? (
        <div className="yui-row">
          <p className="yui-start__checking yui-start__wait" role="status">
            <i className="yui-start__dot is-still" />
            <span className="yui-start__wait-text">{t("start.agent_not_yet", vars)}</span>
            <ActionButton label={t("start.try_again")} onClick={wait.retry} />
          </p>
          <p className="yui-start__checking yui-start__wait yui-start__fade">
            <span className="yui-start__wait-text">{t("start.agent_slow")}</span>
            <ActionButton
              label={t("start.copy_for_agent")}
              onClick={() => void copy.copy(slowReport(agent, __APP_VERSION__, url))}
            />
          </p>
          {copied}
        </div>
      ) : (
        <div className="yui-row">
          <p className="yui-start__checking yui-start__wait" role="status">
            <i className="yui-start__dot" />
            <span className="yui-start__wait-text">{t("start.agent_waiting", vars)}</span>
          </p>
        </div>
      )}
    </>
  );
}
