/** Playful gate: menu resistance and fourth-wall control reactions. */

import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { Attitude } from "../../../contract/types";
import type { ActiveMood, MoodEmotion } from "../../../settings/mood/mood-store";
import type { Relations } from "../../../settings/relations/relations-store";

export type ResistibleAction = "quit" | "step_aside" | "turn-off" | "rest" | "reset";

export type ControlReactionKind =
  | "voice_muted"
  | "pace_less"
  | "click_through"
  | "body_swapped"
  | "speech_stopped";

export interface PlayfulGateInput {
  playfulEnabled: boolean;
  reducedMotion: boolean;
  dnd: boolean;
  stepAside: boolean;
  presenting: boolean;
  fullscreen: boolean;
  excludedAppsIncludesFrontmost: boolean;
  cooldownElapsed: boolean;
  mood: MoodEmotion | null;
  attitude: Attitude;
}

export function evaluatePlayfulGate(_input: PlayfulGateInput): boolean {
  return undefined as unknown as boolean;
}

export interface PlayfulGateDeps {
  playfulEnabled: () => boolean;
  reducedMotion: () => boolean;
  dnd: () => boolean;
  stepAside: () => boolean;
  presenting: () => boolean;
  fullscreen: () => boolean;
  frontmostApp: () => string | null | undefined;
  excludedApps: { includes(app: string | null | undefined): boolean };
  activeMood: { read(nowMs: number): ActiveMood | null };
  relationsSwitch: { get(): { enabled: boolean } };
  relationsStore: { current(): Readonly<Relations> };
  getConfig: () => PlayfulConfig;
  now?: () => number;
}

export interface PlayfulGate {
  getResistibleActions(sessionId: string, now?: number): readonly ResistibleAction[];
  markResisted(sessionId: string, action: ResistibleAction, now?: number): boolean;
  canEmitControlReaction(control: ControlReactionKind, now?: number): boolean;
  markControlReaction(control: ControlReactionKind, now?: number): void;
}

export function attitudeFromRelations(
  _relationsSwitchEnabled: boolean,
  _relations: Readonly<Relations>,
): Attitude {
  return undefined as unknown as Attitude;
}

export function createPlayfulGate(_deps: PlayfulGateDeps): PlayfulGate {
  return {
    getResistibleActions: () => undefined as unknown as readonly ResistibleAction[],
    markResisted: () => undefined as unknown as boolean,
    canEmitControlReaction: () => undefined as unknown as boolean,
    markControlReaction: () => {},
  };
}
