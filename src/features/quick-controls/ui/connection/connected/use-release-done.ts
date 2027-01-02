/** The release done line over the connection: set once a ready names the app's release after one on the same address named another. */

import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import { releaseGap } from "../../../../../io/chat/websocket/release-gap";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { type ChatReading, isSocketReady } from "../chat-connection";

export function useReleaseDone(
  chat: ChatReading,
  webSocketState: WebSocketClientState | undefined,
  setDone: Dispatch<SetStateAction<string | null>>,
): void {
  // The last ready seen for an address and whether it named another release; entering the page leaves it be.
  const last = useRef<{ url: string; gap: boolean } | null>(null);
  useEffect(() => {
    if (!isSocketReady(chat, webSocketState)) return;
    const named = webSocketState.backend_version;
    const gap = named !== undefined && releaseGap(__APP_VERSION__, named) !== null;
    if (last.current?.url === chat.url && last.current.gap && named === __APP_VERSION__) {
      setDone((shown) => shown ?? "release.done");
    }
    last.current = { url: chat.url, gap };
  }, [webSocketState, chat, setDone]);
}
