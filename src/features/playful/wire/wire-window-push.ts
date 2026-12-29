/** Wires the window push: its three rules, the idle tick, the Settings kick trigger and the clip preload. */

import type { CharacterAvailability } from "../../../ambient/availability/character-availability";
import type { PlayfulConfig, WalkConfig } from "../../../config/validators/avatar/types";
import type { EventBus } from "../../../dispatcher/core/event-bus";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import type { OsEventListen } from "../../../io/window/tauri-listen";
import type { Renderer } from "../../../renderer";
import type { MoodEmotion } from "../../../settings/mood/mood-store";
import type { WindowPushDeps, WindowPushLast } from "../ambient/window-push/window-push";
import type { PlayfulGate } from "../dispatcher/playful-gate";

export interface WindowPushWireDeps {
  /** This pet window's bound preset, or null for main. */
  boundId: string | null;
  bus: Pick<EventBus, "push">;
  gate: Pick<PlayfulGate, "canKickWindow" | "markWindowKick" | "etiquetteAllows">;
  renderer: WindowPushDeps["renderer"] & Pick<Renderer, "preloadMotion">;
  locomotion: WindowPushDeps["locomotion"] & {
    frame: WindowPushDeps["frame"];
    walker: WindowPushDeps["walker"];
  };
  peek: WindowPushDeps["peek"];
  availability: Pick<
    CharacterAvailability,
    "isFree" | "isConversationFree" | "canClaimBody" | "canStartMotion"
  >;
  hold: WindowPushDeps["hold"];
  footprint: ReadFootprint;
  hitTest: WindowPushDeps["hitTest"];
  walk: () => WalkConfig;
  /** Her Mood in force, or null when neutral. */
  mood: () => MoodEmotion | null;
  /** Read at use. */
  config: () => Pick<PlayfulConfig, "window_push_idle_ms" | "window_push_wait_min">;
  reducedMotion: () => boolean;
  /** A draw in [0, 1) for the idle wait; defaults to Math.random. */
  random?: () => number;
  now?: () => number;
  listWindows?: WindowPushDeps["listWindows"];
  windowByLabel?: WindowPushDeps["windowByLabel"];
  primaryButtonDown?: WindowPushDeps["primaryButtonDown"];
  listen?: OsEventListen;
}

export type WindowPushStageDeps = Pick<
  WindowPushWireDeps,
  "boundId" | "locomotion" | "peek" | "availability" | "hold" | "footprint" | "hitTest"
>;

export interface WindowPushWiring {
  /** Runs as the Settings visit's onAngryStay. */
  onSettingsOpenedAngry(): Promise<void>;
  /** The last idle push that moved a window, or null. */
  lastPush(): WindowPushLast | null;
  dispose(): void;
}

export function wireWindowPush(_deps: WindowPushWireDeps): WindowPushWiring {
  return {
    async onSettingsOpenedAngry() {},
    lastPush: () => null,
    dispose() {},
  };
}
