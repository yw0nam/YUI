/**
 * The path of an agent that connects over the push socket: the prompt row, then the key row with
 * the command that prints the gateway's key. Connect stores the key and the line follows this
 * attempt's socket.
 */

import { useEffect } from "react";
import type { PushSocketState } from "../../../../../../io/chat/push/push-socket";
import {
  type AgentPreset,
  agentUrl,
} from "../../../../../../settings/backend/chat-provider-presets";
import { PasteKeyRow, usePasteKey } from "../../../sections/key-entry/paste-key-row";
import { hostOf } from "../../../sections/server-line/host";
import type { AgentDeps } from "../agent-deps";
import { CommandLine } from "../command-line";
import { PromptRow } from "../prompt-row";
import { ReplacesLine } from "../replaces-line";
import { setupPrompt } from "../setup-prompt";
import { socketChange, writeSocketConnection } from "./socket-connection";
import type { SocketWait } from "./socket-wait";
import { WaitLines } from "./wait-lines";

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
  /** The chat address in effect before Connect writes. */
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
  const paste = usePasteKey();
  const line = written ? wait?.line(pushState, url) : null;
  const { requestFocus } = paste;
  // A refused key sends the user back to the field to paste again.
  useEffect(() => {
    if (line === "refused") requestFocus();
  }, [line, requestFocus]);

  function connect(): void {
    paste.clearError();
    // Read before the write: it can redraw the page and unmount the field.
    const key = paste.typedKey();
    if (key === "") {
      paste.showError("start.need_key");
      return;
    }
    const change = socketChange(deps, url, urlInUse, key);
    // The wait is armed first: the write reopens the socket synchronously.
    wait?.begin(url, change);
    if (change !== "none") writeSocketConnection(deps, url, key);
  }

  return (
    <>
      <PromptRow
        agent={agent}
        makePrompt={() => setupPrompt(agent, { version: __APP_VERSION__, url })}
      />
      {replaces ? <ReplacesLine name={agent.name} /> : null}
      <PasteKeyRow
        id="yui-start-gateway-key"
        labelKey="start.gateway_key"
        subKey="start.gateway_key_hint"
        placeholderKey="start.gateway_key"
        before={<CommandLine command={agent.agent.keyCommand ?? ""} />}
        actionKey="start.connect"
        classes={{
          row: "yui-start__paste yui-start__rise",
          action: "yui-start__connect",
          checking: "yui-check__checking",
          error: "yui-check__err",
          reopen: "yui-start__reopen",
        }}
        inputRef={paste.inputRef}
        busy={false}
        error={paste.error}
        onAction={connect}
      >
        <WaitLines agent={agent} url={url} vars={vars} line={line} wait={wait} />
      </PasteKeyRow>
    </>
  );
}
