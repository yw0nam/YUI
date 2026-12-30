/** Builds the ports a yui_run script reaches from this window's stores, ask queue, selections and Tauri commands. */

import type { FillerConfig } from "../../config/validators/filler";
import type { StateReader } from "../../contract";
import { type AskQueue, createSettingsRequest } from "../../features/ask";
import { helpText } from "../../io/chat/tools/run/help";
import { createInfoApi } from "../../io/chat/tools/run/info-api";
import { type SelectionPort, selectionRows } from "../../io/chat/tools/run/selection-rows";
import { createSettingsApi } from "../../io/chat/tools/run/settings-api";
import { createStateApi } from "../../io/chat/tools/run/state-api";
import type { YuiRunWindowPorts } from "../../io/chat/tools/run/yui-run-tool";
import { createTauriScreenSourceProvider } from "../../io/window/capture/tauri-screen";
import { fillerEmotionRows } from "../../settings/agent-access/filler-emotion-rows";
import type { SettingsStores } from "../../settings/settings-stores";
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
  /** The window's one StateSnapshot reader; `yui.state.read()` returns its read(). */
  state: Pick<StateReader, "read">;
  vrm: Pick<ReturnType<typeof wireVrmSelection>, "vrmSelection" | "swapVrm">;
  speaker: Pick<ReturnType<typeof wireSpeakerSelection>, "speakerSelection" | "swapSpeaker">;
  /** The filler config whose emotions the emotion rows fall back to. */
  getFillerConfig: () => Pick<FillerConfig, "emotions">;
  /** Runs the agent's settings write so control-store observers stay silent. */
  runAsAgent?: <T>(fn: () => Promise<T> | T) => Promise<T>;
}): YuiRunWindowPorts {
  const monitors = createTauriScreenSourceProvider();
  const rows = [
    ...selectionRows({
      vrm: selectionPort(deps.vrm.vrmSelection, deps.vrm.swapVrm),
      speaker: selectionPort(deps.speaker.speakerSelection, deps.speaker.swapSpeaker),
    }),
    ...fillerEmotionRows(() => deps.getFillerConfig().emotions),
  ];
  const settings = createSettingsApi({
    stores: deps.stores,
    request: createSettingsRequest({
      asks: deps.asks,
      name: deps.name,
    }),
    rows,
    runWrite: deps.runAsAgent,
  });
  return {
    settings,
    state: createStateApi(deps.state),
    info: createInfoApi({
      os: currentOs,
      bodies: () => deps.vrm.vrmSelection.list(),
      voices: () => deps.speaker.speakerSelection.list(),
      monitors: () => monitors.listMonitors(),
    }),
    help: (declarations) => helpText(t, rows, declarations),
  };
}
