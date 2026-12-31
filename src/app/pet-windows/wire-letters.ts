/** Wires her letters in this pet window: the Letters window, the mark beside her, and what a throw tells her. */

import type { Posture } from "../../contract";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  createLetterMark,
  lettersRectBesidePet,
  markPlace,
  pushLetterThrown,
  trackSheetSide,
  wirePetLetters,
} from "../../features/letters";
import type { ReadFootprint } from "../../io/window/geometry/footprint";
import { screenWindow } from "../../io/window/geometry/tauri-frame-window";
import type { Renderer } from "../../renderer/types";
import type { LettersStore } from "../../settings/letters/letters-store";
import { isTauri } from "../../tauri-env";

export function wireLetters(deps: {
  presetId: string | null;
  letters: LettersStore;
  bus: Pick<EventBus, "push">;
  renderer: Pick<Renderer, "getTapPoints">;
  posture(): Posture;
  mount: HTMLElement;
  name(): string;
  away: Parameters<typeof wirePetLetters>[0]["away"];
  openThings(): void;
  register(dispose: () => void): void;
  footprint?: ReadFootprint;
}): { open(): void } {
  const { letters, renderer, mount, register } = deps;
  const pet = wirePetLetters({
    presetId: deps.presetId,
    letters,
    name: deps.name,
    onThrown: (letter) => pushLetterThrown(deps.bus, letter, Date.now()),
    openThings: deps.openThings,
    away: deps.away,
    footprint: deps.footprint,
  });
  register(pet.dispose);

  const sheetSide = trackSheetSide({
    enabled: isTauri(),
    read: async () => (await lettersRectBesidePet(1, deps.footprint)).side,
    onMoved: (cb) => screenWindow().onMoved(() => cb()),
  });
  register(sheetSide.dispose);

  const mark = createLetterMark(mount, {
    letters,
    name: deps.name,
    place: () => {
      const points = renderer.getTapPoints();
      if (!points?.hips) return null;
      const edge = deps.posture().perched_on?.edge;
      return markPlace({
        hips: points.hips,
        charHpx: points.charHpx,
        side: edge === "left" || edge === "right" ? edge : sheetSide.get(),
      });
    },
    onPress: pet.open,
  });
  register(mark.dispose);
  return { open: pet.open };
}
