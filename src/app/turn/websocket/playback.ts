/** Reports a failed turn's end to the WebSocket client as a playback frame. */
import type { PreviousTurnSlot } from "../../../dispatcher/backend/previous-turn";
import type { WebSocketClient } from "../../../io/chat/websocket/websocket-client";

export function wirePlayback(deps: {
  previousTurn: Pick<PreviousTurnSlot, "subscribe">;
  socket: Pick<WebSocketClient, "sendPlayback">;
}): () => void {
  return deps.previousTurn.subscribe((record) => {
    if (!record.turn_id || record.ended !== "failed") return;
    deps.socket.sendPlayback({
      type: "playback",
      turn_id: record.turn_id,
      ended: record.ended,
    });
  });
}
