/** Her Ask performance in a pet window: it reads the Ask window, the renderer, the voice pipeline, her bubble, her drag, her stroll, and the standing check. */

import type { CharacterAvailability } from "../../../../ambient/availability/character-availability";
import type { DragState } from "../../../../ambient/locomotion/drag/drag-state";
import type { ConfigStore } from "../../../../config/store";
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
  renderer: Pick<Renderer, "playMotion" | "releaseKeptMotion">;
  voice: {
    filler: AskPerformanceDeps["filler"];
    resumeThinking(): void;
    speechPlayback: Pick<
      SpeechPlayback,
      "speakAside" | "breakOff" | "hasOutstandingSpeech" | "hasOpenUtterance"
    >;
  };
  surfaces: Pick<Surfaces, "leanTail">;
  settings: Pick<SettingsStores, "fillerSettings">;
  config: Pick<ConfigStore, "get">;
  drag: Pick<DragState, "isUnsettled" | "onSettled">;
  walker: { cancel(): void; isStrolling(): boolean };
  availability: Pick<CharacterAvailability, "isStanding">;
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
    cancelStroll: () => deps.walker.cancel(),
    isStanding: deps.availability.isStanding,
    isStrolling: () => deps.walker.isStrolling(),
    isInTurnReactionFree: deps.isInTurnReactionFree,
    isInTurnBodyFree: deps.isInTurnBodyFree,
    hasOutstandingSpeech: () => voice.speechPlayback.hasOutstandingSpeech(),
    hasOpenUtterance: () => voice.speechPlayback.hasOpenUtterance(),
  });
}
