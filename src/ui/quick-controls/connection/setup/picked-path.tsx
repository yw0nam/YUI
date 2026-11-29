/** The path under row 1 for the picked option: an agent's, by how it connects, or No agent yet's. */

import type { PushSocketState } from "../../../../io/chat/push/push-socket";
import { AGENT_PRESETS } from "../../constants";
import { hostOf } from "../../sections/server-line/host";
import { SocketPath } from "../agent/socket/socket-path";
import type { SocketWait } from "../agent/socket/socket-wait";
import { TokenPath } from "../agent/token/token-path";
import { NoAgentPath } from "../quick-start/no-agent-path";
import type { QuickStart, QuickStartDeps } from "../quick-start/quick-start";
import type { ChatReading } from "./chat-reading";
import { NO_AGENT } from "./choice-row";

export function PickedPath({
  pick,
  chat,
  quick,
  freeOpen,
  onFreeOpen,
  deps,
  onAgentConnected,
  wait,
  pushState,
}: {
  pick: string;
  chat: ChatReading;
  quick: QuickStart;
  freeOpen: boolean;
  onFreeOpen: () => void;
  deps: QuickStartDeps;
  onAgentConnected: () => void;
  wait: SocketWait | null;
  pushState: PushSocketState | undefined;
}) {
  if (pick === NO_AGENT) {
    return <NoAgentPath quick={quick} freeOpen={freeOpen} onFreeOpen={onFreeOpen} />;
  }
  const agent = AGENT_PRESETS.find((p) => p.id === pick);
  if (!agent) return null;
  const replaces = chat.url !== "" && chat.preset?.id !== agent.id;
  return agent.agent.setup === "token" ? (
    <TokenPath
      key={agent.id}
      agent={agent}
      deps={deps}
      replaces={replaces}
      onConnected={onAgentConnected}
    />
  ) : (
    <SocketPath
      key={agent.id}
      agent={agent}
      deps={deps}
      urlInUse={chat.url}
      written={chat.preset?.id === agent.id && hostOf(chat.url) !== ""}
      replaces={replaces}
      wait={wait}
      pushState={pushState}
    />
  );
}
