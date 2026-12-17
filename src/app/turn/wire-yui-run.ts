/** Builds the ports a yui_run script reaches from this window's stores, ask queue, selections and Tauri commands. */

import { invoke } from "@tauri-apps/api/core";
import { type AskQueue, createSettingsRequest } from "../../features/ask";
import { helpText } from "../../io/chat/tools/run/help";
import { createInfoApi } from "../../io/chat/tools/run/info-api";
import { type SelectionPort, selectionRows } from "../../io/chat/tools/run/selection-rows";
import { createSettingsApi } from "../../io/chat/tools/run/settings-api";
import { createStateApi } from "../../io/chat/tools/run/state-api";
import type { YuiRunWindowPorts } from "../../io/chat/tools/run/yui-run-tool";
import { createTauriScreenSourceProvider } from "../../io/window/capture/tauri-screen";
import type { ActiveMood } from "../../settings/mood/mood-store";
import { presetIdForWindow, readPresetList } from "../../settings/preset/active-preset";
import { readOpenPresetIds } from "../../settings/preset/pet-windows";
import type { SettingsStores } from "../../settings/settings-stores";
import type { TogetherReading } from "../../settings/together/together-store";
import { currentOs } from "../../tauri-env";
import { t } from "../../ui/i18n";
import type { wireSpeakerSelection, wireVrmSelection } from "../settings/wire-avatar";

/** Wraps one window selection and its swap into a yui_run row port; an unlisted id rejects. */
export function selectionPort<T extends { id: string }>(
  selection: { list(): T[]; getActiveId(): string },
  swap: (option: T) => Promise<void>,
): SelectionPort {
  return {
    list: () => selection.list(),
    getActiveId: () => selection.getActiveId(),
    swap: (id) => {
      const option = selection.list().find((entry) => entry.id === id);
      if (!option) return Promise.reject(new Error(`no option ${id}`));
      return swap(option);
    },
  };
}

export function wireYuiRun(deps: {
  stores: SettingsStores;
  asks: Pick<AskQueue, "put" | "remove">;
  name(): string;
  lastTogether: { get(): { at: number | null } };
  /** The Mood in force; the reader pairs the store with the Mood switch. */
  mood: { read(nowMs: number): ActiveMood | null };
  together: { read(nowMs: number): TogetherReading | null };
  vrm: Pick<ReturnType<typeof wireVrmSelection>, "vrmSelection" | "swapVrm">;
  speaker: Pick<ReturnType<typeof wireSpeakerSelection>, "speakerSelection" | "swapSpeaker">;
  /** Runs the agent's settings write so control-store observers stay silent. */
  runAsAgent?: <T>(fn: () => Promise<T> | T) => Promise<T>;
}): YuiRunWindowPorts {
  const monitors = createTauriScreenSourceProvider();
  const rows = selectionRows({
    vrm: selectionPort(deps.vrm.vrmSelection, deps.vrm.swapVrm),
    speaker: selectionPort(deps.speaker.speakerSelection, deps.speaker.swapSpeaker),
  });
  const settings = createSettingsApi({
    stores: deps.stores,
    request: createSettingsRequest({
      asks: deps.asks,
      name: deps.name,
    }),
    rows,
  });
  const runAsAgent = deps.runAsAgent;
  const settingsPort =
    runAsAgent === undefined
      ? settings
      : {
          read: settings.read,
          write: (patch: object, why: string | undefined, signal: AbortSignal) =>
            runAsAgent(() => settings.write(patch, why, signal)),
        };
  return {
    settings: settingsPort,
    state: createStateApi({
      startedAt: async () => invoke<number>("app_started_at"),
      lastTogether: () => deps.lastTogether.get().at,
      presets: readPresetList,
      openIds: readOpenPresetIds,
      selfId: presetIdForWindow,
      screenRecording: async () => invoke<string>("screen_recording_permission"),
      mood: () => deps.mood.read(Date.now()),
      together: () => deps.together.read(Date.now()),
    }),
    info: createInfoApi({
      os: currentOs,
      bodies: () => deps.vrm.vrmSelection.list(),
      voices: () => deps.speaker.speakerSelection.list(),
      monitors: () => monitors.listMonitors(),
    }),
    help: (declarations) => helpText(t, rows, declarations),
  };
}
