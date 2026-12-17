/** The pet window's playful wiring: the resistance and control-reaction gate, its store observers and the resisted pick's face and trigger. */

import { prefersReducedMotion } from "../../../ambient/liveliness/tier1";
import type { PlayfulConfig } from "../../../config/validators/avatar/types";
import type { EmotionId, FrontmostState, ResistibleAction } from "../../../contract";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";
import type { Relations } from "../../../settings/relations/relations-store";
import { userAttitude } from "../../../settings/relations/user-closeness";
import type { RestState } from "../../../settings/rest/rest-choices";
import type { SettingsStores } from "../../../settings/settings-stores";
import { type ControlReactionsDeps, createControlReactions } from "../dispatcher/control-reactions";
import { createPlayfulGate, type PlayfulGate } from "../dispatcher/playful-gate";

export interface WirePlayfulDeps {
  bus: Pick<EventBus, "push">;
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
  gate: PlayfulGate;
  /** The picks the open menu session may resist now. */
  getResistibleActions(sessionId: string): readonly ResistibleAction[];
  /** The menu's first pick on a resisted action: record it, show a sulky face and fire the trigger. */
  handleResisted(sessionId: string, action: ResistibleAction): void;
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
    ttsSettings: deps.settings.ttsSettings,
    basePaceSettings: deps.settings.basePaceSettings,
    clickThrough: deps.clickThroughSettings,
    vrmSelection: deps.vrmSelection,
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

  return {
    gate,
    getResistibleActions: (sessionId) => gate.getResistibleActions(sessionId),
    handleResisted(sessionId, action) {
      const at = now();
      if (!gate.markResisted(sessionId, action, at)) return;
      const mood = deps.activeMood.read(at)?.emotion_id;
      const emotion: EmotionId = mood === "sad" || mood === "embarrassed" ? mood : "angry";
      deps.renderer.showFace({ id: emotion }).releaseAfterHold();
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "proactive.ui_resisted",
        ts: at,
        payload: { action },
      });
    },
    dispose() {
      reactions.dispose();
    },
  };
}
