/** Her Ask performance in a pet window: it reads the Ask window, the renderer, the voice pipeline, her bubble, her drag, her stroll, and her posture, seat and peek. */

import type { DragState } from "../../../../ambient/locomotion/drag/drag-state";
import type { ConfigStore } from "../../../../config/store";
import type { Posture } from "../../../../contract";
import { effectiveFillerPool } from "../../../../io/voice/filler/filler-pool";
import type { SpeechPlayback } from "../../../../io/voice/tts/speech-playback";
import type { Renderer } from "../../../../renderer";
import type { SettingsStores } from "../../../../settings/settings-stores";
import type { Surfaces } from "../../../../ui/surfaces/surfaces";
import {
  type AskPerformance,
  type AskPerformanceDeps,
  createAskPerformance,
} from "../../ambient/ask-performance";

export function wireAskPerformance(deps: {
  window: AskPerformanceDeps["window"];
  name: () => string;
  renderer: Pick<Renderer, "playMotion" | "releaseKeptMotion" | "isPerched">;
  voice: {
    filler: AskPerformanceDeps["filler"];
    resumeThinking(): void;
    speechPlayback: Pick<SpeechPlayback, "speakAside" | "breakOff" | "hasOutstandingSpeech">;
  };
  surfaces: Pick<Surfaces, "leanTail">;
  settings: Pick<SettingsStores, "fillerSettings">;
  config: Pick<ConfigStore, "get">;
  drag: Pick<DragState, "isUnsettled" | "onSettled">;
  walker: { cancel(): void; isStrolling(): boolean };
  getPosture: () => Posture;
  isPeeking: () => boolean;
  isInTurnReactionFree: () => boolean;
  isInTurnBodyFree: () => boolean;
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
    cancelStroll: () => deps.walker.cancel(),
    posture: () => deps.getPosture().state,
    isStrolling: () => deps.walker.isStrolling(),
    isInTurnReactionFree: deps.isInTurnReactionFree,
    isInTurnBodyFree: deps.isInTurnBodyFree,
    hasOutstandingSpeech: () => voice.speechPlayback.hasOutstandingSpeech(),
  });
}
