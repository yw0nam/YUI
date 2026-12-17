/** Single-owner observer for fourth-wall control reactions. */

import type { Attitude } from "../../../contract/types";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { BasePace } from "../../../settings/active-hours/base-pace-settings";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import type { PlayfulGate } from "./playful-gate";

export interface ControlReactionsDeps {
  playfulGate: Pick<PlayfulGate, "canEmitControlReaction" | "markControlReaction">;
  bus: Pick<EventBus, "push">;
  speakerSelection: {
    getActiveId(): string;
    subscribe(cb: (active: { id: string }) => void): () => void;
  };
  ttsSettings: {
    get(): { enabled: boolean };
    subscribe(cb: (state: { enabled: boolean }) => void): () => void;
  };
  basePaceSettings: {
    get(): { pace: BasePace };
    subscribe(cb: (state: { pace: BasePace }) => void): () => void;
  };
  clickThrough: {
    get(): { enabled: boolean };
    subscribe(cb: (state: { enabled: boolean }) => void): () => void;
  };
  vrmSelection: {
    getActiveId(): string;
    subscribe(cb: (active: { id: string }) => void): () => void;
  };
  onStopTurns: (cb: () => void) => () => void;
  mood: () => MoodEmotion | null;
  attitude: () => Attitude;
  now?: () => number;
}

export function createControlReactions(_deps: ControlReactionsDeps): { dispose(): void } {
  return { dispose() {} };
}
