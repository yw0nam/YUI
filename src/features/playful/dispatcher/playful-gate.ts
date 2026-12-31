/** Playful gate: etiquette and cooldown holds for menu resistance, fourth-wall control reactions, the Look-away and the window kick; the Quit take asks etiquetteAllows. */

import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import {
  type ControlReactionKind,
  RESISTIBLE_ACTIONS,
  type ResistibleAction,
} from "../../../contract/types";

export type { ControlReactionKind, ResistibleAction };

export interface PlayfulGateInput {
  playfulEnabled: boolean;
  reducedMotion: boolean;
  dnd: boolean;
  stepAside: boolean;
  presenting: boolean;
  fullscreen: boolean;
  excludedAppsIncludesFrontmost: boolean;
  cooldownElapsed: boolean;
}

/** Etiquette and global holds: any one stops resistance, control reactions, and the Quit take's etiquetteAllows. */
export function evaluatePlayfulGate(input: PlayfulGateInput): boolean {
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

export interface PlayfulGateDeps {
  playfulEnabled: () => boolean;
  reducedMotion: () => boolean;
  dnd: () => boolean;
  stepAside: () => boolean;
  presenting: () => boolean;
  fullscreen: () => boolean;
  frontmostApp: () => string | null | undefined;
  excludedApps: { includes(app: string | null | undefined): boolean };
  getConfig: () => PlayfulConfig;
  now?: () => number;
}

export interface PlayfulGate {
  getResistibleActions(sessionId: string, now?: number): readonly ResistibleAction[];
  markResisted(sessionId: string, action: ResistibleAction, now?: number): boolean;
  canEmitControlReaction(control: ControlReactionKind, now?: number): boolean;
  markControlReaction(control: ControlReactionKind, now?: number): void;
  canLookAway(now?: number): boolean;
  markLookAway(now?: number): void;
  canKickWindow(now?: number): boolean;
  markWindowKick(now?: number): void;
  etiquetteAllows(): boolean;
}

export function createPlayfulGate(deps: PlayfulGateDeps): PlayfulGate {
  const now = deps.now ?? Date.now;
  // The open menu session whose resisted actions are remembered.
  let currentSession: { id: string; actions: Set<ResistibleAction> } | null = null;
  // One resistance cooldown shared by every action.
  let lastResistAt: number | undefined;
  // One cooldown per control reaction kind.
  const lastControlAt = new Map<ControlReactionKind, number>();
  let lastLookAwayAt: number | undefined;
  let lastWindowKickAt: number | undefined;

  const gateInput = (cooldownElapsed: boolean): PlayfulGateInput => ({
    playfulEnabled: deps.playfulEnabled(),
    reducedMotion: deps.reducedMotion(),
    dnd: deps.dnd(),
    stepAside: deps.stepAside(),
    presenting: deps.presenting(),
    fullscreen: deps.fullscreen(),
    excludedAppsIncludesFrontmost: deps.excludedApps.includes(deps.frontmostApp()),
    cooldownElapsed,
  });

  const resistCooldownElapsed = (at: number): boolean =>
    lastResistAt === undefined || at - lastResistAt >= deps.getConfig().resist_cooldown_ms;

  const controlCooldownElapsed = (control: ControlReactionKind, at: number): boolean => {
    const last = lastControlAt.get(control);
    return last === undefined || at - last >= deps.getConfig().control_reaction_cooldown_ms;
  };

  const lookAwayCooldownElapsed = (at: number): boolean =>
    lastLookAwayAt === undefined || at - lastLookAwayAt >= deps.getConfig().look_away_cooldown_ms;

  const windowKickCooldownElapsed = (at: number): boolean =>
    lastWindowKickAt === undefined ||
    at - lastWindowKickAt >= deps.getConfig().window_kick_cooldown_ms;

  return {
    getResistibleActions(sessionId, at = now()) {
      if (!evaluatePlayfulGate(gateInput(resistCooldownElapsed(at)))) return [];
      const resisted = currentSession?.id === sessionId ? currentSession.actions : undefined;
      return resisted
        ? RESISTIBLE_ACTIONS.filter((action) => !resisted.has(action))
        : [...RESISTIBLE_ACTIONS];
    },
    markResisted(sessionId, action, at = now()) {
      const resisted = currentSession?.id === sessionId ? currentSession.actions : undefined;
      if (resisted?.has(action)) return false;
      if (!evaluatePlayfulGate(gateInput(resistCooldownElapsed(at)))) return false;
      if (resisted) resisted.add(action);
      else currentSession = { id: sessionId, actions: new Set([action]) };
      lastResistAt = at;
      return true;
    },
    canEmitControlReaction(control, at = now()) {
      return evaluatePlayfulGate(gateInput(controlCooldownElapsed(control, at)));
    },
    markControlReaction(control, at = now()) {
      lastControlAt.set(control, at);
    },
    markLookAway(at = now()) {
      lastLookAwayAt = at;
    },
    canLookAway(at = now()) {
      return evaluatePlayfulGate(gateInput(lookAwayCooldownElapsed(at)));
    },
    canKickWindow(at = now()) {
      return evaluatePlayfulGate(gateInput(windowKickCooldownElapsed(at)));
    },
    markWindowKick(at = now()) {
      lastWindowKickAt = at;
    },
    etiquetteAllows: () => evaluatePlayfulGate(gateInput(true)),
  };
}
