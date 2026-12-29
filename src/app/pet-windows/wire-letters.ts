/** Wires her letters in this pet window: the Letters window, the mark beside her, and what a throw tells her. */

import type { Posture } from "../../contract";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  createLetterMark,
  lettersRectBesidePet,
  markPlace,
  pushLetterThrown,
  wirePetLetters,
} from "../../features/letters";
import { screenWindow } from "../../io/window/geometry/tauri-frame-window";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer/types";
import type { LettersStore } from "../../settings/letters/letters-store";
import { isTauri } from "../../tauri-env";

const log = createLogger("letters");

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
}): { open(): void } {
  const { letters, renderer, mount, register } = deps;
  const pet = wirePetLetters({
    presetId: deps.presetId,
    letters,
    onThrown: (letter) => pushLetterThrown(deps.bus, letter, Date.now()),
    openThings: deps.openThings,
    away: deps.away,
  });
  register(pet.dispose);

  // The side the sheet would open on, read again only when her window moves.
  let side: "left" | "right" = "right";
  let reading = false;
  const readSide = async (): Promise<void> => {
    if (reading) return;
    reading = true;
    try {
      side = (await lettersRectBesidePet(1)).side;
    } catch (error) {
      log.warn("letter_mark_side_failed", { error: String(error) });
    } finally {
      reading = false;
    }
  };
  if (isTauri()) {
    void readSide();
    void screenWindow()
      .onMoved(() => void readSide())
      .then(register)
      .catch((error) => log.warn("letter_mark_move_listen_failed", { error: String(error) }));
  }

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
        side: edge === "left" || edge === "right" ? edge : side,
        window: { width: mount.clientWidth, height: mount.clientHeight },
      });
    },
    onPress: pet.open,
  });
  register(mark.dispose);
  return { open: pet.open };
}
