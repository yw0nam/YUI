/** Why the card's fields are held while WebSocket chat is on, with the link to the transport. */

import { WebSocketReason } from "../../sections/websocket-reason/websocket-reason";
import "./card-rows.css";

export function CardLock() {
  return (
    <p className="yui-card-lock">
      <WebSocketReason reasonKey="websocket.reason_card" hidden={false} />
    </p>
  );
}
