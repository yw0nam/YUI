/** Connects a plain chat server: its model list is read first, and the stores are written only once it has answered. */

import { useEffect, useRef, useState } from "react";
import { type ModelListResult, readModels } from "../../../../../io/http/reader";
import { isValidEndpointUrl } from "../../../../../settings/backend/endpoints-settings";
import { hostOf } from "../../sections/server-line/host";
import { isListed } from "../chat/model-status";
import type { ChatConnection, ChatReading } from "../chat-connection";

/** What the last press of Connect came to. */
export type ServerOutcome =
  | { kind: "idle" | "need_url" | "bad_url" | "need_model" | "refused" }
  | { kind: "waiting" | "no_answer"; host: string }
  | { kind: "error"; host: string; status: number };

export interface ServerConnectDeps {
  connection: ChatConnection;
  /** Environment fetch (selectFetch()), undefined → globalThis.fetch. */
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  /** The connection is written; the answer is the model list just read. */
  onConnected(answer: ModelListResult): void;
}

/** The stored model while it can still answer on `url`, else the first one the server lists. */
function modelOn(chat: ChatReading, url: string, ids: readonly string[]): string {
  const keeps = chat.model !== "" && (chat.url === url || isListed(ids, chat.model));
  return keeps ? chat.model : (ids[0] ?? "");
}

export function useServerConnect({ connection, getFetch, onConnected }: ServerConnectDeps) {
  const [outcome, setOutcome] = useState<ServerOutcome>({ kind: "idle" });
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function connect(typed: { url: string; key: string; model: string }): Promise<void> {
    const url = typed.url.trim();
    if (url === "") return setOutcome({ kind: "need_url" });
    if (!isValidEndpointUrl(url)) return setOutcome({ kind: "bad_url" });
    running.current?.abort();
    const { signal } = (running.current = new AbortController());
    const host = hostOf(url);
    const key = typed.key.trim();
    setOutcome({ kind: "waiting", host });
    let answer: ModelListResult;
    try {
      const fetchImpl = (await getFetch?.()) ?? globalThis.fetch;
      answer = await readModels({ baseUrl: url, apiKey: key, signal, fetch: fetchImpl });
    } catch {
      // Only an abort rejects: a newer press or the card's end took over.
      return;
    }
    if (signal.aborted) return;
    if (answer.kind === "refused") return setOutcome({ kind: "refused" });
    if (answer.kind === "unreachable" || answer.kind === "timeout") {
      return setOutcome({ kind: "no_answer", host });
    }
    if (answer.kind === "http") {
      return setOutcome({ kind: "error", host, status: answer.status });
    }
    const ids = answer.kind === "ok" ? answer.ids : [];
    const model = typed.model.trim() || modelOn(connection.read(), url, ids);
    if (model === "") return setOutcome({ kind: "need_model" });
    setOutcome({ kind: "idle" });
    connection.write({ api: "chat_completions", url, model, key });
    onConnected(answer);
  }

  return { outcome, connect, clearOutcome: () => setOutcome({ kind: "idle" }) };
}
