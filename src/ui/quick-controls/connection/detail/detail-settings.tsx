/**
 * The chat fields set by hand: the chat section and the reasoning-effort row.
 * The page reaches it through `handle`: commit the drafts, enter it, close it.
 */

import { useLayoutEffect, useState } from "react";
import type { Logger } from "../../../../logger";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type { ChatKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import {
  type createEndpointsSettings,
  ENDPOINT_FIELD_SPECS,
  type EndpointOverrides,
  effectiveChatApi,
} from "../../../../settings/backend/endpoints-settings";
import { useFieldForm } from "../../sections/endpoint-fields/endpoint-form";
import type { KeyRowCommit } from "../../sections/key-row/key-row";
import { type ChatPushPort, ChatSection, type ChatSectionHandle } from "../chat/chat-section";
import { EffortRow } from "./effort-row";

export interface DetailSettingsDeps {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  /** chat API key overrides store. Value is secret — no logging. */
  chatKeySettings: ChatKeySettingsStore;
  agentSettings: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "subscribe" | "setReasoningEffort"
  >;
  /** Default bundled-config endpoints to show as placeholder (undefined if not loaded). */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  /** Default bundled-config value for the chat protocol when no override (undefined if not loaded). */
  getDefaultChatApi?: () => string | undefined;
  /** Push transport state for the chat status line. Absent where nothing shows it. */
  pushSocket?: ChatPushPort;
  /** Entries read nothing and notifications check nothing while the panel is closed. */
  isOpen: () => boolean;
  /** Resolves the chat key the chat turn would send, per request (SecretProvider path). */
  getChatApiKey?: () => Promise<string | undefined>;
  /** Environment fetch for the model list read (selectFetch()), undefined → globalThis.fetch. */
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  log: Logger;
}

/** What the page calls on the chat fields; set while it is mounted. */
export interface DetailSettingsHandle {
  current: {
    /** Lands the dirty keys, then the dirty endpoint fields. */
    commit(): void;
    /** The page was entered: the chat section evaluates its read. */
    entered(): void;
    /** The panel closed: drop the in-flight model list read. */
    close(): void;
  } | null;
}

export function DetailSettings({
  handle,
  ...deps
}: DetailSettingsDeps & { handle: DetailSettingsHandle }) {
  const { endpointsSettings, isOpen, log } = deps;
  const [refs] = useState(() => ({
    chat: { current: null } as ChatSectionHandle,
    chatKey: { current: null } as KeyRowCommit,
  }));
  const [onChatCommit] = useState(() => () => refs.chat.current?.evaluate());
  const form = useFieldForm({
    store: endpointsSettings,
    fields: ENDPOINT_FIELD_SPECS,
    keyStores: { chat: deps.chatKeySettings },
    onFieldCommit: (key) => {
      if (key === "chat_base_url") onChatCommit();
    },
    onReset: (service) => {
      if (service === "chat") onChatCommit();
    },
    log,
  });

  useLayoutEffect(() => {
    handle.current = {
      commit() {
        refs.chatKey.current?.();
        form.commitDirty();
      },
      entered() {
        if (isOpen()) refs.chat.current?.evaluate();
      },
      close: () => refs.chat.current?.close(),
    };
    return () => {
      handle.current = null;
    };
  }, [handle, refs, form, isOpen]);

  const push =
    effectiveChatApi(endpointsSettings.current().chat_api, deps.getDefaultChatApi?.()) === "push";

  return (
    <>
      <ChatSection
        endpointsSettings={endpointsSettings}
        chatKeySettings={deps.chatKeySettings}
        form={form}
        getEndpointDefaults={deps.getEndpointDefaults}
        getDefaultChatApi={deps.getDefaultChatApi}
        pushSocket={deps.pushSocket}
        getChatApiKey={deps.getChatApiKey}
        getFetch={deps.getFetch}
        keyCommit={refs.chatKey}
        onChatCommit={onChatCommit}
        handle={refs.chat}
        log={log}
      />
      <EffortRow agentSettings={deps.agentSettings} push={push} log={log} />
    </>
  );
}
