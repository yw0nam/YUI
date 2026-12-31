/** What the chat server answers to its model list: one state for the connection's row and the model field. */

import { isWebSocketApi } from "../../../../../contract";
import type { ModelListResult } from "../../../../../io/http/reader";
import { isValidEndpointUrl } from "../../../../../settings/backend/endpoints-settings";
import type { ChatConnection } from "../chat-connection";
import { createModelRead, modelReadAction } from "./model-read";
import type { ModelStatusPhase } from "./model-status";

export interface ServerRead {
  /** The same object until the next change; null while nothing was read. */
  state(): ModelStatusPhase | null;
  subscribe(cb: () => void): () => void;
  /** After the tab's entry or a changed address, key or type: reads, clears, or leaves the state to the WebSocket. */
  evaluate(): void;
  /** Takes the answer the connect card has just read. */
  adopt(result: ModelListResult): void;
  /** Drops the read in flight. */
  close(): void;
}

export function createServerRead(deps: {
  connection: Pick<ChatConnection, "read">;
  /** Resolves the chat key the chat turn would send, per request (SecretProvider path). */
  getChatApiKey?: () => Promise<string | undefined>;
  /** Environment fetch for the read (selectFetch()), undefined → globalThis.fetch. */
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
}): ServerRead {
  const { connection, getChatApiKey, getFetch } = deps;
  const subscribers = new Set<() => void>();
  let state: ModelStatusPhase | null = null;

  function set(next: ModelStatusPhase | null): void {
    state = next;
    for (const cb of subscribers) cb();
  }

  const read = createModelRead({
    getApiKey: getChatApiKey ?? (async () => undefined),
    getFetch: getFetch ?? (async () => undefined),
    onPhase: (phase) => set(phase.phase === "cleared" ? null : phase),
  });

  return {
    state: () => state,
    subscribe(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    evaluate() {
      const { api, url } = connection.read();
      const action = modelReadAction({
        webSocket: isWebSocketApi(api),
        readable: getChatApiKey !== undefined && getFetch !== undefined,
        urlValid: isValidEndpointUrl(url),
        hasEffectiveUrl: url !== "",
      });
      if (action === "read") read.start(url);
      else read.clear();
    },
    adopt(result) {
      read.abort();
      set({ phase: "done", result });
    },
    close: () => read.abort(),
  };
}
