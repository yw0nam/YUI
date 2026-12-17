/** Playful gate: menu resistance and fourth-wall control reactions. */

import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { Attitude } from "../../../contract/types";
import type { ActiveMood, MoodEmotion } from "../../../settings/mood/mood-store";
import { attitudeOf, type Relations } from "../../../settings/relations/relations-store";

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

const RESISTIBLE_ACTIONS: readonly ResistibleAction[] = [
  "quit",
  "step_aside",
  "turn-off",
  "rest",
  "reset",
];

export function evaluatePlayfulGate(input: PlayfulGateInput): boolean {
  if (
    !input.playfulEnabled ||
    input.reducedMotion ||
    input.dnd ||
    input.stepAside ||
    input.presenting ||
    input.fullscreen ||
    input.excludedAppsIncludesFrontmost ||
    !input.cooldownElapsed
  ) {
    return false;
  }
  return (
    input.mood === "angry" ||
    input.mood === "sad" ||
    input.mood === "embarrassed" ||
    (input.mood === "happy" && input.attitude === "close") ||
    input.attitude === "cold" ||
    input.attitude === "hostile"
  );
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

/** Attitude toward the user from the Relation, or neutral while Relations are off. */
export function attitudeFromRelations(
  relationsSwitchEnabled: boolean,
  relations: Readonly<Relations>,
): Attitude {
  return relationsSwitchEnabled ? attitudeOf(relations.user?.value ?? 0) : "neutral";
}

export function createPlayfulGate(deps: PlayfulGateDeps): PlayfulGate {
  const now = deps.now ?? Date.now;
  // Actions each menu-open session already resisted.
  const resistedBySession = new Map<string, Set<ResistibleAction>>();
  // One resistance cooldown shared by every action.
  let lastResistAt: number | undefined;
  // One cooldown per control reaction kind.
  const lastControlAt = new Map<ControlReactionKind, number>();

  const allows = (at: number, cooldownElapsed: boolean): boolean =>
    evaluatePlayfulGate({
      playfulEnabled: deps.playfulEnabled(),
      reducedMotion: deps.reducedMotion(),
      dnd: deps.dnd(),
      stepAside: deps.stepAside(),
      presenting: deps.presenting(),
      fullscreen: deps.fullscreen(),
      excludedAppsIncludesFrontmost: deps.excludedApps.includes(deps.frontmostApp()),
      cooldownElapsed,
      mood: deps.activeMood.read(at)?.emotion_id ?? null,
      attitude: attitudeFromRelations(
        deps.relationsSwitch.get().enabled,
        deps.relationsStore.current(),
      ),
    });

  const resistCooldownElapsed = (at: number): boolean =>
    lastResistAt === undefined || at - lastResistAt >= deps.getConfig().resist_cooldown_ms;

  const controlCooldownElapsed = (control: ControlReactionKind, at: number): boolean => {
    const last = lastControlAt.get(control);
    return last === undefined || at - last >= deps.getConfig().control_reaction_cooldown_ms;
  };

  return {
    getResistibleActions(sessionId, at = now()) {
      if (!allows(at, resistCooldownElapsed(at))) return [];
      const resisted = resistedBySession.get(sessionId);
      return resisted
        ? RESISTIBLE_ACTIONS.filter((action) => !resisted.has(action))
        : [...RESISTIBLE_ACTIONS];
    },
    markResisted(sessionId, action, at = now()) {
      const resisted = resistedBySession.get(sessionId);
      if (resisted?.has(action)) return false;
      if (!allows(at, resistCooldownElapsed(at))) return false;
      if (resisted) resisted.add(action);
      else resistedBySession.set(sessionId, new Set([action]));
      lastResistAt = at;
      return true;
    },
    canEmitControlReaction(control, at = now()) {
      return allows(at, controlCooldownElapsed(control, at));
    },
    markControlReaction(control, at = now()) {
      lastControlAt.set(control, at);
    },
  };
}
