/**
 * The path of an agent that connects with a gateway token: the prompt row, then the token row with
 * the command that prints the token. Connect probes the agent's Responses endpoint with it.
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { t } from "../../../../i18n";
import { type AgentPreset, agentUrl } from "../../../constants";
import { PasteKeyRow, usePasteKey } from "../../../sections/key-entry/paste-key-row";
import { hostOf } from "../../../sections/server-line/host";
import type { AgentDeps } from "../agent-deps";
import { AgentError } from "../agent-error";
import { copyText } from "../copy-text";
import { PromptRow } from "../prompt-row";
import { ReplacesLine } from "../replaces-line";
import { setupPrompt } from "../setup-prompt";
import { createProbeRun } from "./probe-run";
import { type TokenVerdict, tokenVerdict } from "./token-verdict";
import "../agent.css";

type Failure = Exclude<TokenVerdict, { kind: "accepted" }>;

export function TokenPath({
  agent,
  deps,
  replaces,
  onConnected,
}: {
  agent: AgentPreset;
  deps: Pick<AgentDeps, "endpointsSettings" | "chatKeySettings" | "getFetch">;
  /** Another server is set, which connecting replaces. */
  replaces: boolean;
  /** The token was accepted and written. */
  onConnected: () => void;
}) {
  const paste = usePasteKey();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const url = agentUrl(agent);
  // The token the probe carries: the address write can redraw the panel and unmount the field.
  const probed = useRef("");

  const [run] = useState(() =>
    createProbeRun({
      getFetch: deps.getFetch,
      onResult: (result) =>
        flushSync(() => {
          setBusy(false);
          const verdict = tokenVerdict(result, hostOf(url));
          if (verdict.kind !== "accepted") {
            setFailure(verdict);
            paste.requestFocus();
            return;
          }
          deps.endpointsSettings.set({
            chat_base_url: url,
            chat_model: agent.model ?? "",
            chat_api: agent.chatApi ?? "",
          });
          deps.chatKeySettings.setApiKey(probed.current);
          onConnected();
        }),
    }),
  );
  useEffect(() => () => run.abort(), [run]);

  function connect(): void {
    paste.clearError();
    setFailure(null);
    const token = paste.typedKey();
    if (token === "") {
      paste.showError("start.need_key");
      return;
    }
    setBusy(true);
    probed.current = token;
    run.start(url, token);
  }

  const command = agent.agent.tokenCommand ?? "";
  return (
    <>
      <PromptRow
        agent={agent}
        makePrompt={() => setupPrompt(agent, { version: __APP_VERSION__ })}
      />
      {replaces ? <ReplacesLine name={agent.name} /> : null}
      <PasteKeyRow
        id="yui-start-gateway-token"
        labelKey="start.gateway_token"
        subKey="start.gateway_token_hint"
        placeholderKey="start.gateway_token"
        before={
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
        }
        actionKey="start.connect"
        checkingKey="start.gateway_checking"
        classes={{
          row: "yui-start__paste yui-start__rise",
          action: "yui-start__connect",
          checking: "yui-start__checking",
          error: "yui-start__err",
          reopen: "yui-start__reopen",
        }}
        inputRef={paste.inputRef}
        busy={busy}
        error={paste.error}
        onAction={connect}
      >
        {failure?.kind === "refused" ? (
          <AgentError line={t("start.gateway_refused")} help={t("start.print_token_again")} />
        ) : failure ? (
          <AgentError line={failure.line} help={t("start.agent_error_help")}>
            {" "}
            <button
              className="yui-link-btn yui-help-btn"
              type="button"
              onClick={() => void copyText(failure.copied)}
            >
              {t("start.copy_error")}
            </button>
          </AgentError>
        ) : null}
      </PasteKeyRow>
    </>
  );
}
