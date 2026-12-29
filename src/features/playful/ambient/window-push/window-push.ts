/** Window push: she kicks or pushes one of YUI's own windows aside. */

import type { HoldOptions } from "../../../../ambient/locomotion/hold/holds";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type {
  EmotionId,
  WindowPushAction,
  WindowPushWindow,
  WindowRect,
} from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import type { ScreenMonitor, ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import type { Renderer } from "../../../../renderer";
import type { PushClip } from "./plan";

/** One target window: its real outer frame and whether the user is using it. */
export interface PushTargetWindow extends Pick<ScreenWindow, "frame" | "moveTo"> {
  isFocused(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
}

export type WindowPushCause = "settings_opened" | "idle";

export interface WindowPushDone {
  windowLabel: string;
  clip: PushClip;
  cause: WindowPushCause;
}

export interface WindowPushReacted {
  face?: EmotionId;
  motion?: string;
}

export interface WindowPushLast {
  window: WindowPushWindow;
  action: WindowPushAction;
  since: number;
}

export interface WindowPush {
  /** Kicks the Settings window `label` aside; true once she has started. */
  kickSettings(label: string): Promise<boolean>;
  /** Pushes or kicks the nearest target window at idle; true once she has started. */
  pushNearby(clip: PushClip): Promise<boolean>;
  /** Called once after a push moved its window and her body has settled; returns its disposer. */
  onDone(cb: (done: WindowPushDone) => void): () => void;
  /** What really played in the last run: the face lease and the motion claim that started. */
  reacted: WindowPushReacted;
  /** The last idle push and when it moved its window; null before one and for Settings openers. */
  lastPush(): WindowPushLast | null;
  dispose(): void;
}

export interface WindowPushDeps {
  /** The OS window list front to back, YUI's own windows named. */
  listWindows(): Promise<readonly WindowRect[]>;
  /** A target window by its Tauri label, or null when it is gone. */
  windowByLabel(label: string): Promise<PushTargetWindow | null>;
  /** Whether the primary mouse button is down now. */
  primaryButtonDown(): Promise<boolean>;
  /** Her window and the monitors, as the Settings visit reads them. */
  frame: {
    frameWindow(): ScreenWindow;
    listMonitors(): Promise<ScreenMonitor[]>;
  };
  /** Her feet and body box in screen points. */
  footprint: ReadFootprint;
  /** Her walk tuning: the floor tolerance and the least walkable segment. */
  walk(): WalkConfig;
  /** Holds her still, waits out a travel and lets a seat or a peek go. */
  locomotion: {
    hold(holder: "window-push", on: boolean, opts?: HoldOptions): void;
    abortTravel(): Promise<void>;
    release(): void;
  };
  /** The directed walk to a window x. */
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  /** Leaves the side-peek she may hold. */
  peek: { active(): boolean; exit(): Promise<void> };
  /** The playful gate: Playful reactions off, DND, presentation or reduced motion ends the push. */
  gate: { etiquetteAllows(): boolean };
  /** Step aside or the screen lock suspends her; it ends the push too. */
  hold: { suspended(): boolean };
  /** The own labels this window may push (main: settings, threads; bound: settings-<id>). */
  targets(): readonly string[];
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "onMotionChange"
    | "getCurrentMotionTime"
    | "getMotionDuration"
    | "isPerched"
    | "getPxPerMetre"
    | "showFace"
    | "showReactionMark"
    | "vanish"
    | "appear"
  >;
  hitTest: { setMoving(moving: boolean): void };
  /** Wall clock in ms; defaults to Date.now. */
  now?: () => number;
}

export function createWindowPush(_deps: WindowPushDeps): WindowPush {
  return {
    kickSettings: async () => false,
    pushNearby: async () => false,
    onDone: () => () => {},
    reacted: {},
    lastPush: () => null,
    dispose: () => {},
  };
}
