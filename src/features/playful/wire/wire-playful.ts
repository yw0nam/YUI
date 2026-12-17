/** The pet window's playful wiring: the resistance and control-reaction gate, its store observers and the resisted pick's reaction. */

import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { FrontmostState, ResistibleAction } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { Relations } from "../../../settings/relations/relations-store";
import { userAttitude } from "../../../settings/relations/user-closeness";
import type { RestState } from "../../../settings/rest/rest-choices";
import type { SettingsStores } from "../../../settings/settings-stores";
import { type ControlReactionsDeps, createControlReactions } from "../dispatcher/control-reactions";
import { createPlayfulGate } from "../dispatcher/playful-gate";
import { createResistedReaction } from "../dispatcher/resisted-reaction";

export interface WirePlayfulDeps {
  bus: Pick<EventBus, "push">;
  /** Main's pet window observes the device-wide stores; bound windows observe only their own. */
  isMain: boolean;
  settings: Pick<
    SettingsStores,
    | "playfulReactionsSettings"
    | "ttsSettings"
    | "basePaceSettings"
    | "excludedAppsSettings"
    | "relationsSwitch"
  >;
  /** This window's per-label Click-through flag. */
  clickThroughSettings: ControlReactionsDeps["clickThrough"];
  vrmSelection: ControlReactionsDeps["vrmSelection"];
  speakerSelection: ControlReactionsDeps["speakerSelection"];
  activeHours: { rest(now?: number): RestState | null };
  stepAside: { isAway(): boolean };
  frontmostTracker: {
    get(): FrontmostState | undefined;
    isPresenting(): boolean;
    isFullscreen(): boolean;
  };
  activeMood: { read(nowMs: number): ActiveMood | null };
  relations: { current(): Readonly<Relations> };
  config: { get(): { avatar: { playful: PlayfulConfig } } };
  renderer: Pick<Renderer, "showFace">;
  /** The pet window's composer, whose explicit Stop is one control reaction. */
  surfaces: { onStop(cb: () => void): void };
  now?: () => number;
  reducedMotion?: () => boolean;
}

export interface PlayfulWiring {
  /** The picks the open menu session may resist now. */
  getResistibleActions(sessionId: string): readonly ResistibleAction[];
  /** The menu's first pick on a resisted action: record it, show a sulky face and fire the trigger. */
  handleResisted(sessionId: string, action: ResistibleAction): void;
  /** Runs agent-driven writes with control reactions muted. */
  runSuppressed<T>(fn: () => Promise<T> | T): Promise<T>;
  dispose(): void;
}

export function wirePlayful(deps: WirePlayfulDeps): PlayfulWiring {
  const now = deps.now ?? Date.now;
  const reducedMotion = deps.reducedMotion ?? prefersReducedMotion;
  const gate = createPlayfulGate({
    playfulEnabled: () => deps.settings.playfulReactionsSettings.get().enabled,
    reducedMotion,
    dnd: () => deps.activeHours.rest() !== null,
    stepAside: () => deps.stepAside.isAway(),
    presenting: () => deps.frontmostTracker.isPresenting(),
    fullscreen: () => deps.frontmostTracker.isFullscreen(),
    frontmostApp: () => deps.frontmostTracker.get()?.app,
    excludedApps: deps.settings.excludedAppsSettings,
    activeMood: deps.activeMood,
    relationsSwitch: deps.settings.relationsSwitch,
    relationsStore: deps.relations,
    getConfig: () => deps.config.get().avatar.playful,
    now,
  });
  const reactions = createControlReactions({
    playfulGate: gate,
    bus: deps.bus,
    speakerSelection: deps.speakerSelection,
    clickThrough: deps.clickThroughSettings,
    vrmSelection: deps.vrmSelection,
    ...(deps.isMain
      ? {
          ttsSettings: deps.settings.ttsSettings,
          basePaceSettings: deps.settings.basePaceSettings,
        }
      : {}),
    onExplicitStop: (cb) => {
      let active = true;
      deps.surfaces.onStop(() => {
        if (active) cb();
      });
      return () => {
        active = false;
      };
    },
    mood: () => deps.activeMood.read(now())?.emotion_id ?? null,
    attitude: () =>
      userAttitude({
        relations: deps.relations,
        relationsSwitch: deps.settings.relationsSwitch,
      }),
    now,
  });
  const resistedReaction = createResistedReaction({
    playfulGate: gate,
    bus: deps.bus,
    face: deps.renderer,
    mood: deps.activeMood,
    now,
  });

  return {
    getResistibleActions: (sessionId) => gate.getResistibleActions(sessionId),
    handleResisted: resistedReaction.handleResisted,
    runSuppressed: reactions.runSuppressed,
    dispose() {
      reactions.dispose();
    },
  };
}
