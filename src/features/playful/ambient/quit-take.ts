/** Her side of the Quit take: answers in place or takes the held pill, holds it, and pushes one turn after a put-back. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { MenuHold } from "../../../io/bridge/settings-bridge";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import type { Renderer } from "../../../renderer";
import type { PlayfulGate } from "../dispatcher/playful-gate";

export interface QuitTakeDeps {
  gate: Pick<PlayfulGate, "etiquetteAllows">;
  availability: Pick<CharacterAvailability, "isStanding" | "isConversationFree" | "canClaimBody">;
  /** `setHeldPill` refuses a take (false) while a take is active, before the release beat of a return, and when the clips are not loaded; `contact`, `at_chest` and `release` always carry a rect; a beat that cannot be projected arrives as `dropped`. */
  renderer: Pick<Renderer, "setHeldPill" | "onHeldPill" | "showFace" | "preloadMotion">;
  bus: Pick<EventBus, "push">;
  speech: Pick<SpeechPlayback, "speakAside">;
  /** One line of the quit_confirm tier in the current language; undefined when the tier is empty. */
  line(): string | undefined;
  labels(): { label: string; heldLabel: string };
  now?: () => number;
}

export interface QuitTake {
  /** Resolves once the answer is in `hold()` (or reported, for `in_place`). */
  request(side: "left" | "right"): Promise<void>;
  putBack(): void;
  hover(over: "slot" | "held" | null): void;
  /** The menu closed (also the path of a confirmed quit, whose close comes first): she lets go. */
  drop(): void;
  hold(): MenuHold | undefined;
  subscribe(cb: () => void): () => void;
  dispose(): void;
}

export function createQuitTake(_deps: QuitTakeDeps): QuitTake {
  return {
    async request() {},
    putBack() {},
    hover() {},
    drop() {},
    hold: () => undefined,
    subscribe: () => () => {},
    dispose() {},
  };
}