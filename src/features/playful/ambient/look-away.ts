/** The Look-away rule: a cursor that stays near while her Mood or Closeness rejects it turns her gaze away. */

import type { Closeness, Posture } from "../../../contract";
import type { CursorSource } from "../../../io/window/pet/cursor-source";
import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { PlayfulGate } from "../dispatcher/playful-gate";

export interface LookAwayDeps {
  playfulGate: Pick<PlayfulGate, "etiquetteAllows" | "canLookAway" | "markLookAway">;
  mood: { read(nowMs: number): ActiveMood | null };
  closeness: () => Closeness;
  clickThrough: () => boolean;
  availability: { isFree(): boolean };
  posture: () => Posture["state"];
  renderer: Pick<
    Renderer,
    | "getTapPoints"
    | "setGazeAversion"
    | "showFaceIfResting"
    | "showReactionMark"
    | "isAttentionActive"
    | "getCurrentMotion"
  >;
  now?: () => number;
}

export interface LookAway {
  /** Starts watching the shared cursor poll and the presses on her stage. */
  watch(cursor: Pick<CursorSource, "subscribe">, stage: EventTarget): void;
  dispose(): void;
}

export function createLookAway(_deps: LookAwayDeps): LookAway {
  return {
    watch() {},
    dispose() {},
  };
}
