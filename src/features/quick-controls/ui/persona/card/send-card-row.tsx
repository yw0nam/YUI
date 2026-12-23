/** Whether her personality goes to the agent as its instructions; held with the reason on WebSocket. */

import type { Logger } from "../../../../../logger";
import type { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { WebSocketReason } from "../../sections/websocket-reason/websocket-reason";
import { StoreSwitchRow } from "../../switches/store-switch-row";

interface SendCardRowProps {
  agentSettings: Pick<
    ReturnType<typeof createAgentSettings>,
    "current" | "setSendCard" | "subscribe"
  >;
  locked: boolean;
  log: Logger;
}

export function SendCardRow({ agentSettings, locked, log }: SendCardRowProps) {
  return (
    <StoreSwitchRow
      className="yui-card-switch"
      labelKey="card.send_label"
      ariaKey="card.send_label"
      disabled={locked}
      reason={<WebSocketReason reasonKey="websocket.reason_card" hidden={!locked} />}
      store={{
        get: () => ({ enabled: agentSettings.current().send_card }),
        setEnabled: agentSettings.setSendCard,
        subscribe: agentSettings.subscribe,
      }}
      logKey="card_send_toggle"
      log={log}
    />
  );
}
