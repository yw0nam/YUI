/** The WebSocket client's Asks fed into the window's Ask queue and their Answers sent back. */
import type { AskAnswer } from "../../../contract";
import type { AskOwner, AskQueue } from "../../../features/ask";
import type { WebSocketClient } from "../../../io/chat/websocket/websocket-client";

/** Feeds the WebSocket client's Asks into the window's ask queue and sends their Answers back. */
export function wireAskSession({
  socket,
  asks,
}: {
  socket: Pick<WebSocketClient, "onAsk" | "onAskEnd" | "onState" | "sendAnswer">;
  asks: Pick<AskQueue, "put" | "remove">;
}): () => void {
  const owner: AskOwner<AskAnswer> = {
    answer: (value) => socket.sendAnswer({ type: "answer", ...value }),
  };
  const offs = [
    socket.onAsk((frame) => asks.put(owner, frame)),
    socket.onAskEnd((id) => asks.remove(owner, id)),
    socket.onState((state) => {
      if (state.kind !== "ready") asks.remove(owner);
    }),
  ];
  return () => {
    for (const off of offs) off();
    asks.remove(owner);
  };
}
