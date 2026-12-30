/** Wires the pet window's client tools and the adapters their requests, yui_run and local-access notices read. */

import type { FillerConfig } from "../../config/validators/filler";
import type { StateReader } from "../../contract";
import { type AskQueue, createPluginRequest } from "../../features/ask";
import { execEndMessage, type PetLocalAccessClient } from "../../features/local-access";
import type { PlayfulWiring } from "../../features/playful";
import { createActivityClient } from "../../io/activity/activity-client";
import type { McpHost } from "../../io/mcp-host/mcp-host";
import { privacySettingsOpener } from "../../io/window/capture/open-screen-settings";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import type { SettingsStores } from "../../settings/settings-stores";
import { isMacOS, isTauri } from "../../tauri-env";
import type { TurnNoticeStore } from "../../ui/chips/turn-notice";
import { t } from "../../ui/i18n";
import { localAccessBlockedNotice } from "../../ui/notices/local-access-blocked";
import type { wireSpeakerSelection, wireVrmSelection } from "../settings/wire-avatar";
import { createPetWindowTools } from "./pet-window-tools";
import { wireYuiRun } from "./wire-yui-run";

type ToolsDeps = Parameters<typeof createPetWindowTools>[0];

export function wirePetTools(deps: {
  bound: boolean;
  footprint: ReadFootprint;
  floorTolerancePx: ToolsDeps["floorTolerancePx"];
  settings: SettingsStores;
  screenCapturer: ToolsDeps["screen"]["capturer"];
  relations: ToolsDeps["relations"];
  mood: ToolsDeps["mood"];
  letters: ToolsDeps["letters"];
  targets: ToolsDeps["targets"];
  recordAddressed: ToolsDeps["recordAddressed"];
  mcpHost: McpHost;
  threads: ToolsDeps["threads"];
  asks: Pick<AskQueue, "put" | "remove">;
  name: () => string;
  state: Pick<StateReader, "read">;
  vrm: Pick<ReturnType<typeof wireVrmSelection>, "vrmSelection" | "swapVrm">;
  speaker: Pick<ReturnType<typeof wireSpeakerSelection>, "speakerSelection" | "swapSpeaker">;
  getFillerConfig: () => Pick<FillerConfig, "emotions">;
  runAsAgent: PlayfulWiring["runSuppressed"];
  localAccess: PetLocalAccessClient;
  turnNotice: Pick<TurnNoticeStore, "show">;
  artifactTool: ToolsDeps["artifactTool"];
}): ReturnType<typeof createPetWindowTools> {
  return createPetWindowTools({
    bound: deps.bound,
    footprint: deps.footprint,
    floorTolerancePx: deps.floorTolerancePx,
    screen: {
      allowRequests: () => deps.settings.screenshotSettings.get().allowRequests,
      capturer: deps.screenCapturer,
    },
    relationsEnabled: () => deps.settings.relationsSwitch.get().enabled,
    relations: deps.relations,
    mood: deps.mood,
    moodEnabled: () => deps.settings.moodSwitch.get().enabled,
    letters: deps.letters,
    targets: deps.targets,
    recordAddressed: deps.recordAddressed,
    mcpHost: deps.mcpHost,
    threads: deps.threads,
    activity: createActivityClient(),
    noticing: () => deps.settings.noticingSettings.get(),
    requestPlugin: createPluginRequest({
      asks: deps.asks,
      name: deps.name,
    }),
    run: wireYuiRun({
      stores: deps.settings,
      asks: deps.asks,
      name: deps.name,
      state: deps.state,
      vrm: deps.vrm,
      speaker: deps.speaker,
      getFillerConfig: deps.getFillerConfig,
      runAsAgent: deps.runAsAgent,
    }),
    localAccess: {
      client: deps.localAccess,
      asks: deps.asks,
      characterName: deps.name,
      onOsPermissionDenied: () => {
        deps.turnNotice.show(
          localAccessBlockedNotice(
            privacySettingsOpener("files", { tauri: isTauri(), mac: isMacOS() }),
          ),
        );
      },
      onAccessTimedOut: () => {
        deps.turnNotice.show({ message: t("local_access.timed_out") });
      },
      onExecEnded: (end) => {
        deps.turnNotice.show({ message: execEndMessage(end) });
      },
    },
    artifactTool: deps.artifactTool,
  });
}
