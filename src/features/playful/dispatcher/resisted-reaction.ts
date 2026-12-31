/** The menu's resisted pick: records it on the gate, shows a brief sulky face and fires the trigger. */

import type { EmotionId, ResistibleAction } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { PlayfulGate } from "./playful-gate";

export interface ResistedReactionDeps {
  playfulGate: Pick<PlayfulGate, "markResisted">;
  bus: Pick<EventBus, "push">;
  face: Pick<Renderer, "showFace">;
  mood: { read(nowMs: number): ActiveMood | null };
  now?: () => number;
}

export interface ResistedReaction {
  handleResisted(sessionId: string, action: ResistibleAction): void;
}

/** The menu item's label as the prompt shows it. */
const RESISTIBLE_LABELS = {
  step_aside: "Step aside",
  "turn-off": "Turn off",
  rest: "Rest",
  reset: "Reset chat",
} satisfies Record<ResistibleAction, string>;

export function createResistedReaction(deps: ResistedReactionDeps): ResistedReaction {
  const now = deps.now ?? Date.now;
  return {
    handleResisted(sessionId, action) {
      const at = now();
      if (!deps.playfulGate.markResisted(sessionId, action, at)) return;
      const mood = deps.mood.read(at)?.emotion_id;
      const emotion: EmotionId = mood === "sad" || mood === "embarrassed" ? mood : "angry";
      deps.face.showFace({ id: emotion }).releaseAfterHold();
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "proactive.ui_resisted",
        ts: at,
        payload: { action: RESISTIBLE_LABELS[action] },
      });
    },
  };
}
