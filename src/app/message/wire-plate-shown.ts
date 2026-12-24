/** Whether the character window's name plate shows: beside a second open character it says who speaks, and it carries a lost connection. */

import type { WebSocketClient } from "../../io/chat/websocket/websocket-client";
import { type PetWindows, readOpenPresetIds } from "../../settings/preset/pet-windows";
import type { MessagePlate } from "../../ui/message/message-plate";

export function wirePlateShown(deps: {
  plate: Pick<MessagePlate, "setConnection" | "setShown">;
  socket: Pick<WebSocketClient, "getState" | "onState">;
  petWindows: Pick<PetWindows, "subscribe">;
}): () => void {
  let lost = false;
  const render = (): void => deps.plate.setShown(lost || readOpenPresetIds().length > 1);
  const onState = ({ kind }: ReturnType<WebSocketClient["getState"]>): void => {
    // An attempt settles nothing: the plate keeps what the last one ended in.
    if (kind === "connecting") return;
    const conn = kind === "reconnecting" || kind === "failed" ? kind : "up";
    lost = conn !== "up";
    deps.plate.setConnection(conn);
    render();
  };
  onState(deps.socket.getState());
  render();
  const offState = deps.socket.onState(onState);
  const offWindows = deps.petWindows.subscribe(render);
  return () => {
    offState();
    offWindows();
  };
}
