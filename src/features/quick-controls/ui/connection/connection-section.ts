/** The character's connection: the group on the Connection tab, the fields in its Advanced, and what the panel calls on both. */

import { createElement, createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createPageRevision } from "../page-view";
import { ChatFields, type ChatFieldsDeps } from "./chat/chat-fields";
import { createServerRead } from "./chat/server-read";
import {
  type ChatConnection,
  type ChatConnectionDeps,
  createChatConnection,
} from "./chat-connection";
import type { GuidedSetupHandle } from "./setup/guided-handle";
import { GuidedSetup, type GuidedSetupDeps } from "./setup/guided-setup";

export interface ConnectionSectionDeps
  extends ChatFieldsDeps,
    GuidedSetupDeps,
    Pick<ChatConnectionDeps, "getDefaultChatApi"> {
  /** Resolves the chat key the chat turn would send, per request (SecretProvider path). */
  getChatApiKey?: () => Promise<string | undefined>;
}

export interface ConnectionSection {
  connection: ChatConnection;
  /** The connect card, or the connection in use. */
  card(): ReactNode;
  /** The connection field by field, for Advanced. */
  fields(): ReactNode;
  /** Re-reads every source. */
  refresh(): void;
  /** The tab showed: asks the chat server again. */
  entered(): void;
  /** Lands the typed key and fields, and drops the check in flight. */
  close(): void;
}

export function createConnectionSection(deps: ConnectionSectionDeps): ConnectionSection {
  const connection = createChatConnection(deps);
  const serverRead = createServerRead({
    connection,
    getChatApiKey: deps.getChatApiKey,
    getFetch: deps.getFetch,
  });
  const guided = createRef<GuidedSetupHandle>();
  const commit = createRef<() => void>();
  const revision = createPageRevision();

  return {
    connection,
    card: () =>
      revision.view(() =>
        createElement(GuidedSetup, {
          connection,
          serverRead,
          webSocketClient: deps.webSocketClient,
          getFetch: deps.getFetch,
          onConnected: deps.onConnected,
          openVoice: deps.openVoice,
          onTalk: deps.onTalk,
          handle: guided,
        }),
      ),
    fields: () =>
      revision.view(() =>
        createElement(ChatFields, {
          connection,
          serverRead,
          endpointsSettings: deps.endpointsSettings,
          chatKeySettings: deps.chatKeySettings,
          agentSettings: deps.agentSettings,
          getEndpointDefaults: deps.getEndpointDefaults,
          log: deps.log,
          commit,
        }),
      ),
    refresh: revision.bump,
    entered(): void {
      serverRead.evaluate();
      flushSync(() => guided.current?.settle());
    },
    close(): void {
      commit.current?.();
      serverRead.close();
      guided.current?.settle();
    },
  };
}
