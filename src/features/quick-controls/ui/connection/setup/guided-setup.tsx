/** The tab's first group: the connect card until a connection is set, then the connection, with the card over it while it changes. */

import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isWebSocketApi } from "../../../../../contract";
import { type SocketWait, useSocketWait } from "../agent/socket/socket-wait";
import type { ServerRead } from "../chat/server-read";
import { type ChatConnection, isSocketReady } from "../chat-connection";
import { ConnectedState } from "../connected/connected-state";
import type { NextRowProps } from "../connected/next-row";
import { useReleaseDone } from "../connected/use-release-done";
import type { ServerConnectDeps } from "../quick-start/use-server-connect";
import type { WebSocketClientPanelPort } from "../websocket-client-port";
import { NO_AGENT } from "./choice-row";
import { ConnectCard } from "./connect-card";
import type { GuidedSetupHandle } from "./guided-handle";

export interface GuidedSetupDeps extends NextRowProps {
  webSocketClient?: WebSocketClientPanelPort;
  getFetch?: ServerConnectDeps["getFetch"];
  onConnected: () => void;
}

interface GuidedSetupProps extends GuidedSetupDeps {
  connection: ChatConnection;
  serverRead: ServerRead;
  handle: Ref<GuidedSetupHandle>;
}

const NO_SOCKET = () => () => {};

export function GuidedSetup({
  connection,
  serverRead,
  webSocketClient,
  getFetch,
  onConnected,
  openVoice,
  onTalk,
  handle,
}: GuidedSetupProps) {
  const [pick, setPick] = useState("");
  // Change shows the card above the connection.
  const [choosing, setChoosing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [, storesChanged] = useReducer((n: number) => n + 1, 0);
  const webSocketState = useSyncExternalStore(webSocketClient?.onState ?? NO_SOCKET, () =>
    webSocketClient?.getState(),
  );
  const read = useSyncExternalStore(serverRead.subscribe, serverRead.state);
  const connectedCb = useRef(onConnected);
  connectedCb.current = onConnected;
  const waitRef = useRef<SocketWait | null>(null);

  const closeChoice = useCallback(() => {
    setChoosing(false);
    setPick("");
  }, []);
  // Every connect lands here once: the done line, the card folds away, and a socket attempt it replaced ends.
  const connected = useCallback(() => {
    waitRef.current?.cancel();
    setDone("start.done");
    closeChoice();
    connectedCb.current();
  }, [closeChoice]);
  const wait = useSocketWait(webSocketClient, { connected, unchanged: closeChoice });
  waitRef.current = wait;

  useEffect(() => connection.subscribe(storesChanged), [connection]);

  useImperativeHandle(handle, () => ({
    settle() {
      setDone(null);
      // A pick with no connection yet stays.
      if (choosing) closeChoice();
    },
  }));

  const chat = connection.read();
  useReleaseDone(chat, webSocketState, setDone);
  const waiting = wait?.pending() ?? false;
  const inUse = chat.server !== "none" && !waiting;
  const agentId = chat.server === "agent" ? (chat.preset?.id ?? "") : "";

  function change(): void {
    if (choosing) {
      closeChoice();
      return;
    }
    setPick(agentId || (isWebSocketApi(chat.api) ? "" : NO_AGENT));
    setChoosing(true);
    setDone(null);
    if (agentId && !isSocketReady(chat, webSocketState)) wait?.watch();
  }

  return (
    <>
      {!inUse || choosing ? (
        <ConnectCard
          pick={pick || (waiting ? agentId : "")}
          onPick={setPick}
          chat={chat}
          wait={wait}
          webSocketState={webSocketState}
          server={{
            connection,
            getFetch,
            onConnected(answer) {
              serverRead.adopt(answer);
              connected();
            },
          }}
        />
      ) : null}
      {inUse ? (
        <ConnectedState
          chat={chat}
          done={done}
          webSocketState={webSocketState}
          serverRead={read}
          onReconnect={() =>
            isWebSocketApi(chat.api) ? webSocketClient?.reconnectNow() : serverRead.evaluate()
          }
          choosing={choosing}
          onChange={change}
          openVoice={openVoice}
          onTalk={onTalk}
        />
      ) : null}
    </>
  );
}
