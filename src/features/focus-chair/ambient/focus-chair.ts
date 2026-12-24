/** The Focus chair rule: when a Focus seats her in the armchair, and when she dozes, wakes and stands. */

import type { Posture } from "../../../contract";
import type { Renderer } from "../../../renderer";

export interface FocusChairDeps {
  isFocusOn(): boolean;
  posture(): Posture["state"];
  /** Her body is free, her speech aside (CharacterAvailability.isInTurnBodyFree). */
  isBodyFree(): boolean;
  /** No turn runs and no speech is owed (CharacterAvailability.isConversationFree). */
  isConversationFree(): boolean;
  /** An ambient clip plays. */
  isAmbient(): boolean;
  isEntranceRunning(): boolean;
  /** Her stage, where a press on her lands. */
  stage: Pick<EventTarget, "addEventListener" | "removeEventListener">;
  renderer: Pick<Renderer, "setArmchair" | "onArmchair">;
  pushSit(): void;
  pushLeave(): void;
  holdGazeDisabled(holder: string): () => void;
  reducedMotion(): boolean;
  now?: () => number;
}

export interface FocusChair {
  dispose(): void;
}

export function createFocusChair(_deps: FocusChairDeps): FocusChair {
  return { dispose() {} };
}
