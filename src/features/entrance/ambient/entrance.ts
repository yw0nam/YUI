/**
 * entrance — the launch entrance runner. It decides whether this boot performs the entrance,
 * acquires the holds that keep the rest of the client off her while it plays, plays one variant
 * against the monitor holding her window, and always sets her back on the floor before letting go.
 */

import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import {
  monitorAtLogical,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../logger";
import type { FaceLease } from "../../../renderer";

const log = createLogger("entrance");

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

export function createEntrance(deps: EntranceDeps): Entrance {
  let reserved = false;
  let running = false;
  let started = false;
  let disposed = false;
  let controller: AbortController | null = null;

  /** Reveals her canvas and lets go of the reservation without an entrance. */
  const skip = (): void => {
    reserved = false;
    running = false;
    deps.revealStage();
  };

  /** Holds her for one entrance, then puts her on the floor before anything else may take her. */
  async function run(monitor: ScreenMonitor): Promise<void> {
    const active = new AbortController();
    controller = active;
    const { signal } = active;
    running = true;
    reserved = false;
    let settleRun!: () => void;
    const settled = new Promise<void>((resolve) => {
      settleRun = resolve;
    });
    /** Stops the entrance and settles once she is on the floor and every hold is given back. */
    const abortRun = (): Promise<void> => {
      if (!signal.aborted) active.abort();
      return settled;
    };
    // Undo steps run newest first: a safety reveal, the subscriptions, her climb and face, then the holds.
    const undo: Array<() => void> = [];

    try {
      deps.holdLocomotion("entrance", true, {
        keepsGeometry: true,
        pausesKeepOnScreen: true,
        onAbort: () => abortRun(),
      });
      undo.push(deps.holdPassthrough("entrance"));
      undo.push(deps.holdGazeDisabled("entrance"));
      const face = deps.holdNeutralFace();
      undo.push(() => face.release());
      deps.pushClimbStart();
      undo.push(() => deps.pushClimbEnd());
      undo.push(
        deps.subscribeSuspended((suspended) => {
          if (suspended) void abortRun();
        }),
      );
      undo.push(
        deps.subscribeTurnStart(() => {
          void abortRun();
        }),
      );
      undo.push(() => deps.revealStage());

      if (!signal.aborted && !disposed) {
        try {
          await deps.variant.play(monitor, signal);
        } catch (err) {
          log.warn("entrance_variant_failed", { error: String(err) });
        }
      }
    } finally {
      for (let step = undo.pop(); step; step = undo.pop()) {
        try {
          step();
        } catch (err) {
          log.warn("entrance_teardown_failed", { error: String(err) });
        }
      }
      try {
        // The entrance keeps her geometry until she stands on the floor.
        if (!disposed) await deps.placeOnFloor();
      } catch (err) {
        log.warn("entrance_floor_failed", { error: String(err) });
      } finally {
        deps.holdLocomotion("entrance", false);
      }
      running = false;
      reserved = false;
      controller = null;
      settleRun();
    }
  }

  return {
    reserve() {
      if (!disposed) reserved = true;
    },
    async start() {
      if (disposed || started) return;
      started = true;
      let claimed = false;
      try {
        claimed = await deps.claimLaunch();
      } catch (err) {
        log.warn("entrance_claim_failed", { error: String(err) });
      }
      if (!claimed || disposed) {
        skip();
        return;
      }
      if (deps.reducedMotion() || deps.isSuspended()) {
        reserved = false;
        deps.revealStage();
        try {
          await deps.placeOnFloor();
        } catch (err) {
          log.warn("entrance_floor_failed", { error: String(err) });
        }
        running = false;
        return;
      }
      let monitor: ScreenMonitor | null = null;
      try {
        const [frame, monitors] = await Promise.all([
          deps.screenWindow().frame(),
          deps.listMonitors(),
        ]);
        monitor =
          monitorAtLogical(monitors, frame.x + frame.width / 2, frame.y + frame.height / 2) ??
          monitors[0] ??
          null;
      } catch (err) {
        log.warn("entrance_monitor_failed", { error: String(err) });
      }
      if (disposed) {
        skip();
        return;
      }
      if (!monitor) {
        skip();
        try {
          await deps.placeOnFloor();
        } catch (err) {
          log.warn("entrance_floor_failed", { error: String(err) });
        }
        return;
      }
      await run(monitor);
    },
    isRunning: () => !disposed && (reserved || running),
    dispose() {
      disposed = true;
      reserved = false;
      controller?.abort();
    },
  };
}
