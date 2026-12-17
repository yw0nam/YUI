/** Playful gate: menu resistance and fourth-wall control reactions. */

import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { Attitude } from "../../../contract/types";
import type { ActiveMood, MoodEmotion } from "../../../settings/mood/mood-store";
import type { Relations } from "../../../settings/relations/relations-store";
import { userAttitude } from "../../../settings/relations/user-closeness";

export type ResistibleAction = "quit" | "step_aside" | "turn-off" | "rest" | "reset";

export type ControlReactionKind =
  | "voice_muted"
  | "pace_less"
  | "click_through"
  | "body_swapped"
  | "speech_stopped";

export interface PlayfulEtiquetteInput {
  playfulEnabled: boolean;
  reducedMotion: boolean;
  dnd: boolean;
  stepAside: boolean;
  presenting: boolean;
  fullscreen: boolean;
  excludedAppsIncludesFrontmost: boolean;
  cooldownElapsed: boolean;
}

export interface PlayfulGateInput extends PlayfulEtiquetteInput {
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

/** Etiquette and global holds: any one stops both resistance and control reactions. */
export function evaluatePlayfulEtiquette(input: PlayfulEtiquetteInput): boolean {
  return (
    input.playfulEnabled &&
    !input.reducedMotion &&
    !input.dnd &&
    !input.stepAside &&
    !input.presenting &&
    !input.fullscreen &&
    !input.excludedAppsIncludesFrontmost &&
    input.cooldownElapsed
  );
}

/** Resistance needs etiquette plus a sulking, happy-close or cold/hostile emotional state. */
export function evaluatePlayfulGate(input: PlayfulGateInput): boolean {
  if (!evaluatePlayfulEtiquette(input)) return false;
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

export function createPlayfulGate(deps: PlayfulGateDeps): PlayfulGate {
  const now = deps.now ?? Date.now;
  // The open menu session whose resisted actions are remembered.
  let currentSession: { id: string; actions: Set<ResistibleAction> } | null = null;
  // One resistance cooldown shared by every action.
  let lastResistAt: number | undefined;
  // One cooldown per control reaction kind.
  const lastControlAt = new Map<ControlReactionKind, number>();

  const etiquetteInput = (cooldownElapsed: boolean): PlayfulEtiquetteInput => ({
    playfulEnabled: deps.playfulEnabled(),
    reducedMotion: deps.reducedMotion(),
    dnd: deps.dnd(),
    stepAside: deps.stepAside(),
    presenting: deps.presenting(),
    fullscreen: deps.fullscreen(),
    excludedAppsIncludesFrontmost: deps.excludedApps.includes(deps.frontmostApp()),
    cooldownElapsed,
  });

  const allows = (at: number, cooldownElapsed: boolean): boolean =>
    evaluatePlayfulGate({
      ...etiquetteInput(cooldownElapsed),
      mood: deps.activeMood.read(at)?.emotion_id ?? null,
      attitude: userAttitude({
        relations: deps.relationsStore,
        relationsSwitch: deps.relationsSwitch,
      }),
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
      const resisted = currentSession?.id === sessionId ? currentSession.actions : undefined;
      return resisted
        ? RESISTIBLE_ACTIONS.filter((action) => !resisted.has(action))
        : [...RESISTIBLE_ACTIONS];
    },
    markResisted(sessionId, action, at = now()) {
      const resisted = currentSession?.id === sessionId ? currentSession.actions : undefined;
      if (resisted?.has(action)) return false;
      if (!allows(at, resistCooldownElapsed(at))) return false;
      if (resisted) resisted.add(action);
      else currentSession = { id: sessionId, actions: new Set([action]) };
      lastResistAt = at;
      return true;
    },
    canEmitControlReaction(control, at = now()) {
      return evaluatePlayfulEtiquette(etiquetteInput(controlCooldownElapsed(control, at)));
    },
    markControlReaction(control, at = now()) {
      lastControlAt.set(control, at);
    },
  };
}
