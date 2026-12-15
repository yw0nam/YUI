/** The path under row 1 for the picked option: an agent's, by how it connects, or No agent yet's. */

import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { hostOf } from "../../sections/server-line/host";
import type { AgentDeps } from "../agent/agent-deps";
import { SocketPath } from "../agent/socket/socket-path";
import type { SocketWait } from "../agent/socket/socket-wait";
import { NoAgentPath } from "../quick-start/no-agent-path";
import type { ChatReading } from "./chat-reading";
import { NO_AGENT } from "./choice-row";

export function PickedPath({
  pick,
  chat,
  deps,
  wait,
  pushState,
}: {
  pick: string;
  chat: ChatReading;
  deps: Pick<AgentDeps, "endpointsSettings" | "chatKeySettings">;
  wait: SocketWait | null;
  pushState: PushSocketState | undefined;
}) {
  if (pick === NO_AGENT) {
    return <NoAgentPath />;
  }
  const agent = AGENT_PRESETS.find((p) => p.id === pick);
  if (!agent) return null;
  const replaces = chat.url !== "" && chat.preset?.id !== agent.id;
  return (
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
