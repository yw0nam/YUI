/** The WebSocket client, its chat id, and the delegations and reasoning stores its frames feed. */
import type { EndpointsConfig } from "../../../contract";
import {
  createDelegationHistory,
  type DelegationHistory,
} from "../../../io/bridge/delegations/delegation-history";
import { publishDelegations } from "../../../io/bridge/delegations/delegations-bridge";
import {
  createDelegationsStore,
  type DelegationsStore,
} from "../../../io/bridge/delegations/delegations-store";
import { publishReasoning } from "../../../io/bridge/reasoning/reasoning-bridge";
import {
  createReasoningStore,
  type ReasoningStore,
} from "../../../io/bridge/reasoning/reasoning-store";
import { publishWebSocketClient } from "../../../io/bridge/websocket/websocket-client-bridge";
import type { ClientTool } from "../../../io/chat/tools/client-tools";
import type { ExpressVocabulary } from "../../../io/chat/vocabulary/express-vocabulary";
import {
  createWebSocketClient,
  type WebSocketClient,
  webSocketVocabularyOf,
} from "../../../io/chat/websocket/websocket-client";
import {
  createChatIdSettings,
  localStorageChatIdStorage,
} from "../../../settings/backend/chat-id-settings";

/**
 * The WebSocket transport's shared stores — the socket, the chat id it identifies with, and the
 * delegations and reasoning its frames feed. Inert until bind(): the vocabulary is empty and the
 * stop is a no-op until the configured bootstrap wires them.
 */
type WebSocketStores = ReturnType<typeof createWebSocketStores>;

export function createWebSocketStores(deps: {
  getEndpoints: () => Pick<EndpointsConfig, "chat_base_url">;
  getChatKey: () => Promise<string | undefined>;
  register: (fn: () => void) => void;
  /** Builds the socket; tests pass a fake that captures its deps. Default: createWebSocketClient. */
  createClient?: typeof createWebSocketClient;
}): {
  webSocketClient: WebSocketClient;
  delegations: DelegationsStore;
  delegationHistory: DelegationHistory;
  reasoning: ReasoningStore;
  stopTurn(): void;
  bind(deps: {
    vocabulary: () => ExpressVocabulary;
    stopTurn: () => void;
    windowTools?: readonly ClientTool[];
  }): void;
  unbind(): void;
} {
  let publishedVocabulary: (() => ExpressVocabulary) | null = null;
  // The window tools land with bind(); the socket declares them in `hello.tools` and in each `tools` frame.
  let windowTools: readonly ClientTool[] = [];
  // The panel's session reset stops the running turn the way the stop button does; the shared
  // closure exists once the configured bootstrap has wired it.
  let stopTurn: () => void = () => {};
  const chatIdSettings = createChatIdSettings({ storage: localStorageChatIdStorage() });
  const createClient = deps.createClient ?? createWebSocketClient;
  const webSocketClient = createClient({
    chatBaseUrl: () => deps.getEndpoints().chat_base_url,
    chatId: () => chatIdSettings.get().chat_id,
    getKey: deps.getChatKey,
    vocabulary: () => webSocketVocabularyOf(publishedVocabulary?.()),
    tools: () => windowTools.map((tool) => tool.definition),
    version: () => __APP_VERSION__,
  });
  deps.register(webSocketClient.dispose);
  deps.register(chatIdSettings.dispose);
  // The backend's delegations frames land here; the chip and the settings mirror both read it.
  const delegations = createDelegationsStore();
  const delegationHistory = createDelegationHistory();
  deps.register(delegationHistory.dispose);
  // The backend's reasoning deltas land here; the message window's chip mirrors it.
  const reasoning = createReasoningStore();
  return {
    webSocketClient,
    delegations,
    delegationHistory,
    reasoning,
    stopTurn: () => stopTurn(),
    bind: (bound: {
      vocabulary: () => ExpressVocabulary;
      stopTurn: () => void;
      windowTools?: readonly ClientTool[];
    }) => {
      publishedVocabulary = bound.vocabulary;
      stopTurn = bound.stopTurn;
      windowTools = bound.windowTools ?? [];
    },
    unbind: () => {
      publishedVocabulary = null;
      stopTurn = () => {};
      windowTools = [];
    },
  };
}

/** Serves the WebSocket stores to the other windows, which read them over the bridge. */
export function publishWebSocketStores(
  stores: WebSocketStores,
  bridge: Parameters<typeof publishWebSocketClient>[0]["bridge"] &
    Parameters<typeof publishDelegations>[0]["bridge"] &
    Parameters<typeof publishReasoning>[0]["bridge"],
  register: (fn: () => void) => void,
): void {
  // The settings window has no socket of its own: it reads this one and asks it to reset.
  register(
    publishWebSocketClient({ socket: stores.webSocketClient, stopTurn: stores.stopTurn, bridge }),
  );
  // The delegations list rides the same bridge; a fresh settings window asks for the current list.
  register(publishDelegations({ store: stores.delegations, bridge }));
  register(publishReasoning({ store: stores.reasoning, bridge }));
}
