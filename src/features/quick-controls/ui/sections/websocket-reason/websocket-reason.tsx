/**
 * The line under a control the WebSocket transport cannot use: why, then a link to the Connection page's
 * chat protocol select. The link only moves there; it never changes the transport.
 */

import "./websocket-reason.css";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";

export function WebSocketReason({ reasonKey, hidden }: { reasonKey: string; hidden: boolean }) {
  return (
    <span className="yui-row__sub yui-websocket-reason" hidden={hidden}>
      {`${t(reasonKey)} `}
      <Button variant="link" className="yui-websocket-reason__link">
        {t("websocket.to_transport")}
      </Button>
    </span>
  );
}

/** Every reason link under `root` calls `onLink`, which shows and focuses the chat protocol select. */
export function bindTransportLinks(root: HTMLElement, onLink: () => void): () => void {
  function handleClick(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest(".yui-websocket-reason__link")) onLink();
  }
  root.addEventListener("click", handleClick);
  return () => root.removeEventListener("click", handleClick);
}
