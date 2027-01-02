/**
 * The path of an agent that connects over the WebSocket client: the prompt row, then the key row with
 * the command that prints the gateway's key. Connect stores the key and the line follows this
 * attempt's socket.
 */

import { useEffect } from "react";
import type { WebSocketClientState } from "../../../../../../io/chat/websocket/websocket-client";
import {
  type AgentPreset,
  agentUrl,
} from "../../../../../../settings/backend/chat-provider-presets";
import { PasteKeyRow } from "../../../sections/key-entry/paste-key-row";
import { usePasteKey } from "../../../sections/key-entry/use-paste-key";
import { hostOf } from "../../../sections/server-line/host";
import type { ChatConnection, ChatReading } from "../../chat-connection";
import { CommandLine } from "../command-line";
import { PromptRow } from "../prompt-row";
import { ReplacesLine } from "../replaces-line";
import { setupPrompt } from "../setup-prompt";
import { type SocketWait, socketChange } from "./socket-wait";
import { WaitLines } from "./wait-lines";

interface SocketPathProps {
  agent: AgentPreset;
  connection: ChatConnection;
  /** The connection as Connect finds it. */
  chat: ChatReading;
  /** Null where the panel has no WebSocket port: the character's window is not open. */
  wait: SocketWait | null;
  webSocketState: WebSocketClientState | undefined;
}

export function SocketPath({ agent, connection, chat, wait, webSocketState }: SocketPathProps) {
  // The stores hold this agent's connection with an address that parses: the line follows its socket.
  const written = chat.preset?.id === agent.id && hostOf(chat.url) !== "";
  // A WebSocket connection already written keeps its address; the preset's is the one a first write uses.
  const url = written ? chat.url : agentUrl(agent);
  const vars = { name: agent.name, host: hostOf(url) };
  const paste = usePasteKey();
  const line = written ? wait?.line(webSocketState, url) : null;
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
    const change = socketChange(chat, url, key);
    // The wait is armed first: the write reopens the socket synchronously.
    wait?.begin(url, change);
    if (change !== "none") connection.write({ api: "websocket", url, key });
  }

  return (
    <>
      <PromptRow
        agent={agent}
        makePrompt={() => setupPrompt(agent, { version: __APP_VERSION__, url })}
      />
      {chat.url !== "" && chat.preset?.id !== agent.id ? <ReplacesLine name={agent.name} /> : null}
      <PasteKeyRow
        id="yui-agent-gateway-key"
        labelKey="start.gateway_key"
        subKey="start.gateway_key_hint"
        before={<CommandLine command={agent.agent.keyCommand ?? ""} />}
        actionKey="start.connect"
        classes={{
          row: "yui-agent__rise",
          checking: "yui-check__checking",
          error: "yui-check__err",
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
