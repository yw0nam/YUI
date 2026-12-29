/** The Settings open while she is angry: kick the Settings window aside when she can, else sulk. */

import type { CharacterAvailability } from "../../../../ambient/availability/character-availability";
import type { Renderer } from "../../../../renderer";
import type { PlayfulGate } from "../../dispatcher/playful-gate";

const SULK_MOTION_ID = "sulk";

export interface AngryOpenDeps {
  gate: Pick<PlayfulGate, "canKickWindow" | "markWindowKick">;
  availability: Pick<
    CharacterAvailability,
    "isConversationFree" | "canClaimBody" | "canStartMotion"
  >;
  /** Tries to kick the Settings window aside; true once she has started. */
  kick(): Promise<boolean>;
  renderer: Pick<Renderer, "playMotion">;
  reducedMotion(): boolean;
}

export function createAngryOpen(deps: AngryOpenDeps): () => Promise<void> {
  return async () => {
    if (
      deps.gate.canKickWindow() &&
      deps.availability.isConversationFree() &&
      deps.availability.canClaimBody()
    ) {
      if (await deps.kick()) {
        deps.gate.markWindowKick();
        return;
      }
    }
    if (
      deps.availability.canStartMotion() &&
      deps.availability.isConversationFree() &&
      !deps.reducedMotion()
    ) {
      deps.renderer.playMotion({ id: SULK_MOTION_ID });
    }
  };
}
