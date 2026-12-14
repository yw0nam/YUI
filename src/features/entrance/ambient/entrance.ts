/**
 * entrance — the launch entrance runner. It decides whether this boot performs the entrance,
 * acquires the holds that keep the rest of the client off her while it plays, plays one variant
 * against the monitor holding her window, and always sets her back on the floor before letting go.
 */

import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import type { ScreenMonitor, ScreenWindow } from "../../../io/window/geometry/screen-geometry";
import type { FaceLease } from "../../../renderer";

/** One way the launch entrance plays out on her window. */
export interface EntranceVariant {
  /** Plays the entrance stamped on `monitor`; settles when it finishes or `signal` aborts. */
  play(monitor: ScreenMonitor, signal: AbortSignal): Promise<void>;
}

/** What the entrance runner takes from the stage it runs on. */
export interface EntranceDeps {
  /** One variant of the launch entrance. */
  variant: EntranceVariant;
  /** Whether this boot performs the entrance; consumed once per app process whatever the answer. */
  claimLaunch: () => Promise<boolean>;
  reducedMotion: () => boolean;
  isSuspended: () => boolean;
  /** Runs `cb` on every suspension change; returns its disposer. */
  subscribeSuspended: (cb: (suspended: boolean) => void) => () => void;
  /** Runs `cb` when a backend turn starts; returns its disposer. */
  subscribeTurnStart: (cb: () => void) => () => void;
  listMonitors: () => Promise<ScreenMonitor[]>;
  screenWindow: () => Pick<ScreenWindow, "frame">;
  holdLocomotion: (holder: "entrance", on: boolean, opts?: HoldOptions) => void;
  holdPassthrough: (holder: string) => () => void;
  holdGazeDisabled: (holder: string) => () => void;
  holdNeutralFace: () => FaceLease;
  pushClimbStart: () => void;
  pushClimbEnd: () => void;
  revealStage: () => void;
  placeOnFloor: () => Promise<void>;
}

/** The launch entrance's public surface. */
export interface Entrance {
  /** Marks the entrance reserved, before competing wiring initializes. */
  reserve(): void;
  /** Runs the entrance once this launch claims it; resolves once she is on the floor and free again. */
  start(): Promise<void>;
  /** True while reserved or playing. */
  isRunning(): boolean;
  dispose(): void;
}

export function createEntrance(_deps: EntranceDeps): Entrance {
  return {
    reserve() {},
    async start() {},
    isRunning: () => false,
    dispose() {},
  };
}
