/** Her Ask performance in a pet window: it reads the Ask window, the renderer, the voice pipeline, her bubble, her drag and her seat or peek. */

import {
  type AskPerformance,
  type AskPerformanceDeps,
  createAskPerformance,
} from "../../ambient/ask-performance/ask-performance";
import type { DragState } from "../../ambient/locomotion/drag/drag-state";
import type { ConfigStore } from "../../config/store";
import { effectiveFillerPool } from "../../io/voice/filler/filler-pool";
import type { Renderer } from "../../renderer";
import type { SettingsStores } from "../../settings/settings-stores";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import type { VoicePipeline } from "../turn/voice/wire-voice-pipeline";

export function wireAskPerformance(deps: {
  window: AskPerformanceDeps["window"];
  name: () => string;
  renderer: Pick<Renderer, "playMotion" | "setMotionMirror" | "releaseKeptMotion" | "isPerched">;
  voice: Pick<VoicePipeline, "filler" | "resumeThinking" | "speechPlayback">;
  surfaces: Pick<Surfaces, "leanTail">;
  settings: Pick<SettingsStores, "fillerSettings">;
  config: Pick<ConfigStore, "get">;
  drag: Pick<DragState, "isUnsettled" | "onSettled">;
  isPeeking: () => boolean;
}): AskPerformance {
  const { renderer, voice } = deps;
  return createAskPerformance({
    window: deps.window,
    name: deps.name,
    renderer,
    filler: voice.filler,
    resumeThinking: () => voice.resumeThinking(),
    speech: voice.speechPlayback,
    lines: () => effectiveFillerPool(deps.settings.fillerSettings.get(), deps.config.get().filler),
    leanTail: (side) => deps.surfaces.leanTail(side),
    isDropUnsettled: deps.drag.isUnsettled,
    onDropSettled: deps.drag.onSettled,
    isPerched: () => renderer.isPerched(),
    isPeeking: deps.isPeeking,
  });
}
