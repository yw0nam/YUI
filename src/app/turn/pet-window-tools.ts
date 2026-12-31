/** The declared window tools and the yui API namespaces this window has. */

import { invoke } from "@tauri-apps/api/core";
import { createLocalAccessTools, type LocalAccessToolsDeps } from "../../features/local-access";
import { createPluginsApi } from "../../features/plugins";
import { createTerminalApi, createThreadsApi } from "../../features/threads";
import type { ActivityClient } from "../../io/activity/activity-client";
import type { AvatarExecutor } from "../../io/bridge/inbox/avatar-executor";
import type { CandidateRecord } from "../../io/chat/record/turn-record-log";
import { createAddressCharacterTool } from "../../io/chat/tools/address-character";
import { createAvatarTools, createLookApi } from "../../io/chat/tools/avatar";
import type { ClientTool } from "../../io/chat/tools/client-tools";
import { createLookScreenTool } from "../../io/chat/tools/look-screen";
import { createSetMoodTool } from "../../io/chat/tools/mood";
import { createRateRelationTool } from "../../io/chat/tools/relation";
import { createActivityApi } from "../../io/chat/tools/run/activity-api";
import { createLettersApi } from "../../io/chat/tools/run/letters-api";
import type { RequestPlugin } from "../../io/chat/tools/run/plugin-request-frame";
import { createWaitingApi, type WaitingItem } from "../../io/chat/tools/run/waiting-api";
import { createYuiRunTool, type YuiRunWindowPorts } from "../../io/chat/tools/run/yui-run-tool";
import type { ScreenQueryPorts } from "../../io/chat/tools/screen-query";
import { createGuideApi } from "../../io/guide/guide-docs";
import type { McpHost } from "../../io/mcp-host/mcp-host";
import type { ThreadsClient } from "../../io/threads/threads-client";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import type { ScreenMonitor } from "../../io/window/geometry/screen-geometry";
import type { LettersStore } from "../../settings/letters/letters-store";
import type { MoodStore } from "../../settings/mood/mood-store";
import type { NoticingSettings } from "../../settings/noticing/noticing-settings";
import type { PresetEntry } from "../../settings/preset/active-preset";
import type { RelationsStore } from "../../settings/relations/relations-store";
import { isTauri } from "../../tauri-env";

/** The body and screen ports the tools read once locomotion exists. */
type Locomotion = {
  getAvatarExecutor(): AvatarExecutor | null;
  frame: {
    frameWindow: ScreenQueryPorts["getWindow"];
    listMonitors(): Promise<ScreenMonitor[]>;
  };
};

export function createPetWindowTools(deps: {
  bound: boolean;
  /** Where she is on screen, for the tools that look through her eyes and place her. */
  footprint: ReadFootprint;
  /** How far her feet may sit from a floor and still stand on it. */
  floorTolerancePx: () => number;
  screen: Pick<ScreenQueryPorts, "allowRequests" | "capturer">;
  relations: RelationsStore;
  /** The Relations switch, read when a call runs. */
  relationsEnabled: () => boolean;
  /** This character's lasting Mood that set_mood writes and clears. */
  mood: Pick<MoodStore, "set" | "clear">;
  /** The Mood switch, read when a call runs. */
  moodEnabled: () => boolean;
  /** This character's letters that yui.letters writes, lists and closes. */
  letters: Pick<LettersStore, "open" | "past" | "write" | "close">;
  /** The other open presets rate_relation can name. */
  targets: () => PresetEntry[];
  /** Records the reply's recipient for the addressed producer; returns the id recorded earlier, if any. */
  recordAddressed: Parameters<typeof createAddressCharacterTool>[0]["record"];
  /** The MCP host client yui.plugins calls. */
  mcpHost: McpHost;
  /** The window's Thread store reader; null outside main's window. */
  threads: Pick<ThreadsClient, "threads"> | null;
  /** The activity record's search; null outside the desktop app. */
  activity: Pick<ActivityClient, "search"> | null;
  /** The noticing switch, read when a declaration or call runs; pause keeps the activity namespace. */
  noticing: () => Pick<NoticingSettings, "enabled">;
  /** The Plugin request yui.plugins.add and remove ask with. */
  requestPlugin: RequestPlugin;
  /** What a yui_run script reaches. */
  run: YuiRunWindowPorts;
  /** The local read and search tools' ports. */
  localAccess: LocalAccessToolsDeps;
  /** The read-only Artifact window's show_artifact tool (declared in Tauri windows only). */
  artifactTool: ClientTool;
}): {
  tools: ClientTool[];
  setLocomotion(locomotion: Locomotion): void;
  setWaiting(rows: () => WaitingItem[]): void;
} {
  // The stage exists after these tools, so its executor and frame stay late-bound.
  let locomotion: Locomotion | null = null;
  // The waiting rows read the dispatcher and the signal buffers, which exist after these tools too.
  let waitingRows: (() => WaitingItem[]) | null = null;
  const getExecutor = (): AvatarExecutor | null => locomotion?.getAvatarExecutor() ?? null;
  const screen: ScreenQueryPorts = {
    allowRequests: deps.screen.allowRequests,
    getWindow: () => locomotion?.frame.frameWindow() ?? null,
    listMonitors: () => locomotion?.frame.listMonitors() ?? Promise.resolve([]),
    capturer: deps.screen.capturer,
    footprint: deps.footprint,
    floorTolerancePx: deps.floorTolerancePx,
  };
  const rate = createRateRelationTool({
    store: deps.relations,
    targets: deps.targets,
    enabled: deps.relationsEnabled,
  });
  const mood = createSetMoodTool({
    store: deps.mood,
    enabled: deps.moodEnabled,
  });
  const address = createAddressCharacterTool({
    targets: deps.targets,
    record: deps.recordAddressed,
  });
  if (!isTauri()) return { tools: [rate, mood, address], setLocomotion() {}, setWaiting() {} };
  const activity = deps.activity;
  const namespaces = {
    guide: createGuideApi(),
    letters: createLettersApi(deps.letters),
    terminal: createTerminalApi({ invoke }),
    plugins: createPluginsApi({
      host: deps.mcpHost,
      request: deps.requestPlugin,
    }),
    ...(deps.bound ? {} : { look: createLookApi(getExecutor) }),
    ...(deps.threads ? { threads: createThreadsApi(deps.threads) } : {}),
    ...(activity
      ? {
          activity: createActivityApi({
            search: (query, limit) => activity.search(query, limit),
            noticing: deps.noticing,
          }),
        }
      : {}),
    waiting: createWaitingApi({
      waiting: () => waitingRows?.() ?? [],
      ended: async (sinceMs) => {
        const lines = await invoke<string[]>("read_candidate_records", { sinceMs });
        return lines.flatMap((line) => {
          try {
            return [JSON.parse(line) as CandidateRecord];
          } catch {
            // A half-written last line fails to parse and is left out.
            return [];
          }
        });
      },
    }),
  };
  const displays = async () => (await deps.run.info()).monitors;
  const tools = [
    rate,
    mood,
    address,
    ...(deps.bound
      ? []
      : [
          ...createAvatarTools(getExecutor, displays),
          createLookScreenTool(screen, {
            displays,
            recordingDenied: async () =>
              (await deps.run.state()).permissions.screen_recording === "denied",
            allow: async (why, signal) =>
              (await deps.run.settings.write({ privacy: { screen_requests: true } }, why, signal))[
                "privacy.screen_requests"
              ],
          }),
        ]),
    deps.artifactTool,
    createYuiRunTool({ ...deps.run, namespaces }),
    ...createLocalAccessTools(deps.localAccess),
  ];
  return {
    tools,
    setLocomotion(next) {
      locomotion = next;
    },
    setWaiting(rows) {
      waitingRows = rows;
    },
  };
}
