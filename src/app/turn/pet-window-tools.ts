/** The declared window tools and the yui API namespaces this window has. */

import { invoke } from "@tauri-apps/api/core";
import { createPluginsApi } from "../../features/plugins";
import { createTerminalApi, createThreadsApi } from "../../features/threads";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import { createAddressCharacterTool } from "../../io/chat/tools/address-character";
import { createAvatarTools, createLookApi } from "../../io/chat/tools/avatar";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import { createRateRelationTool } from "../../io/chat/tools/relation";
import type { RequestPlugin } from "../../io/chat/tools/run/plugin-request-frame";
import { createWaitingApi, type WaitingItem } from "../../io/chat/tools/run/waiting-api";
import { createYuiRunTool, type YuiRunWindowPorts } from "../../io/chat/tools/run/yui-run-tool";
import type { ScreenQueryPorts } from "../../io/chat/tools/screen-query";
import { createGuideApi } from "../../io/guide/guide-docs";
import type { McpHost } from "../../io/mcp-host/mcp-host";
import type { ThreadsClient } from "../../io/threads/threads-client";
import { type PresetEntry, presetIdForWindow } from "../../settings/preset/active-preset";
import type { RelationsStore } from "../../settings/relations/relations-store";
import { isTauri } from "../../tauri-env";

/** The body and screen ports the tools read once locomotion exists. */
type Locomotion = {
  getAvatarExecutor(): AvatarExecutor | null;
  frame: {
    frameWindow: ScreenQueryPorts["getWindow"];
    listMonitors: ScreenQueryPorts["listMonitors"];
  };
};

export function createPetWindowTools(deps: {
  bound: boolean;
  getExecutor: () => AvatarExecutor | null;
  screen: ScreenQueryPorts;
  relations: RelationsStore;
  /** The Relations switch, read when a call runs. */
  relationsEnabled: () => boolean;
  /** The other open presets rate_relation can name. */
  targets: () => PresetEntry[];
  /** Records the reply's recipient for the addressed producer; returns the id recorded earlier, if any. */
  recordAddressed: Parameters<typeof createAddressCharacterTool>[0]["record"];
  /** The MCP host client yui.plugins calls. */
  mcpHost: McpHost;
  /** The window's Thread store reader; null outside main's window. */
  threads: Pick<ThreadsClient, "threads"> | null;
  /** The waiting rows this window's dispatcher and signal buffers hold, read when a call runs. */
  waiting?: () => WaitingItem[];
  /** The Plugin request yui.plugins.add and remove ask with. */
  requestPlugin: RequestPlugin;
  /** What a yui_run script reaches. */
  run: YuiRunWindowPorts;
}): {
  tools: ClientTool[];
  setLocomotion(locomotion: Locomotion): void;
  setWaiting(rows: () => WaitingItem[]): void;
} {
  const rate = createRateRelationTool({
    store: deps.relations,
    targets: deps.targets,
    enabled: deps.relationsEnabled,
  });
  const address = createAddressCharacterTool({
    targets: deps.targets,
    record: deps.recordAddressed,
  });
  if (!isTauri()) return { tools: [rate, address], setLocomotion() {}, setWaiting() {} };
  const namespaces = {
    guide: createGuideApi(),
    terminal: createTerminalApi({ presetId: presetIdForWindow, invoke }),
    plugins: createPluginsApi({
      host: deps.mcpHost,
      presetId: presetIdForWindow,
      request: deps.requestPlugin,
    }),
    ...(deps.bound ? {} : { look: createLookApi(deps.getExecutor, deps.screen) }),
    ...(deps.threads ? { threads: createThreadsApi(deps.threads) } : {}),
    ...(deps.waiting ? { waiting: createWaitingApi({ waiting: deps.waiting }) } : {}),
  };
  const tools = [
    rate,
    address,
    ...(deps.bound ? [] : createAvatarTools(deps.getExecutor)),
    createYuiRunTool({ ...deps.run, namespaces }),
  ];
  return { tools, setLocomotion() {}, setWaiting() {} };
}
