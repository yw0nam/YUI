/** wires the launch Entrance into the pet window: the once-per-process launch claim and the stage holds around the climb. */

import { prefersReducedMotion } from "../../ambient/liveliness/tier1";
import type { EntranceConfig } from "../../config/validators/avatar/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import {
  type BottomEdgeDeps,
  createBottomEdgeEntrance,
  createEntrance,
  type Entrance,
  type EntranceDeps,
} from "../../features/entrance";
import type { EffectiveHold } from "../../features/step-aside";
import { waitRefit } from "../../io/window/pet/page-refit";
import { createLogger } from "../../logger";
import type { Renderer } from "../../renderer";
import type { FlagSettingsStore } from "../../settings/persisted-store";
import type { wireLocomotion } from "./wire-locomotion";

const log = createLogger("wire-entrance");

/** Session key holding the app process stamp whose launch the Entrance already claimed. */
export const ENTRANCE_LAUNCH_KEY = "yui.entrance.launch";

/** What the launch Entrance takes from the pet window it runs on. */
export interface WireEntranceDeps {
  /** Her stage element: the class that hides her until her first peek frame renders. */
  stage: { classList: Pick<DOMTokenList, "remove"> };
  renderer: BottomEdgeDeps["renderer"] & Pick<Renderer, "showFace">;
  locomotion: Pick<ReturnType<typeof wireLocomotion>, "ready" | "hold" | "drop" | "frame">;
  hitTest: { holdPassthrough(holder: string): () => void };
  gaze: { holdDisabled(holder: string): () => void };
  bus: Pick<EventBus, "push">;
  hold: Pick<EffectiveHold, "suspended" | "subscribe">;
  subscribePipelineBusy: (cb: (busy: boolean) => void) => () => void;
  onUtteranceStart: (cb: () => void) => () => void;
  getConfig: () => EntranceConfig;
  register: (teardown: () => void) => void;
  /** Test injection: the launch claim, in place of the Tauri read. */
  claimLaunch?: () => Promise<boolean>;
  /** Test injection: the reduced-motion read. */
  reducedMotion?: () => boolean;
  /** Test injection: the wait for her page to refit after a frame write. */
  refitTo?: (width: number, height: number) => Promise<void>;
}

/**
 * Claims this boot's launch for the Entrance, once per app process: the stamp is the process's
 * `app_started_at`, so a reload or preset switch in the same process finds it already taken.
 */
export async function claimEntranceLaunch(opts?: {
  storage?: Pick<Storage, "getItem" | "setItem">;
  readAppStartedAt?: () => Promise<number>;
}): Promise<boolean> {
  let startedAt: number;
  try {
    startedAt = opts?.readAppStartedAt
      ? await opts.readAppStartedAt()
      : await import("@tauri-apps/api/core").then(({ invoke }) => invoke<number>("app_started_at"));
  } catch (err) {
    log.warn("entrance_launch_read_failed", { error: String(err) });
    return false;
  }
  if (!Number.isFinite(startedAt)) {
    log.warn("entrance_launch_read_failed", { error: String(startedAt) });
    return false;
  }
  const storage = opts?.storage ?? globalThis.sessionStorage;
  const token = String(startedAt);
  if (storage?.getItem(ENTRANCE_LAUNCH_KEY) === token) return false;
  try {
    storage?.setItem(ENTRANCE_LAUNCH_KEY, token);
  } catch {
    // A storage the browser refuses to write still lets this boot climb.
  }
  return true;
}

/** Whether the launch Entrance should run on this boot, once its per-process launch token has been claimed. */
export function shouldAttemptEntrance(opts: {
  claimed: boolean;
  enabled: boolean;
  reducedMotion: boolean;
  suspended: boolean;
}): boolean {
  return opts.claimed && opts.enabled && !opts.reducedMotion && !opts.suspended;
}

/** Plans the launch Entrance: whether it runs, and the stage hidden until its first peek frame. */
export function planEntrance(deps: {
  claimed: boolean;
  entranceSettings?: Pick<FlagSettingsStore, "get">;
  hold: Pick<EffectiveHold, "suspended">;
  stage?: { classList: Pick<DOMTokenList, "add" | "remove"> } | null;
  register: (teardown: () => void) => void;
}): boolean {
  const willAttemptEntrance = shouldAttemptEntrance({
    claimed: deps.claimed,
    enabled: deps.entranceSettings?.get().enabled ?? true,
    reducedMotion: prefersReducedMotion(),
    suspended: deps.hold.suspended(),
  });
  if (willAttemptEntrance) {
    deps.stage?.classList.add("is-entrance-hidden");
    deps.register(() => deps.stage?.classList.remove("is-entrance-hidden"));
  }
  return willAttemptEntrance;
}

export function wireEntrance(deps: WireEntranceDeps): Entrance {
  const revealStage = (): void => deps.stage.classList.remove("is-entrance-hidden");
  const variant = createBottomEdgeEntrance({
    screenWindow: () => deps.locomotion.frame.frameWindow(),
    renderer: deps.renderer,
    getConfig: deps.getConfig,
    refitTo: deps.refitTo ?? waitRefit,
    revealStage,
  });
  const entranceDeps: EntranceDeps = {
    variant,
    claimLaunch: async () => {
      await deps.locomotion.ready;
      return (deps.claimLaunch ?? claimEntranceLaunch)();
    },
    reducedMotion: deps.reducedMotion ?? prefersReducedMotion,
    isSuspended: () => deps.hold.suspended(),
    subscribeSuspended: (cb) => deps.hold.subscribe(() => cb(deps.hold.suspended())),
    subscribeTurnStart: (cb) => {
      const offBusy = deps.subscribePipelineBusy((busy) => {
        if (busy) cb();
      });
      const offSpeech = deps.onUtteranceStart(cb);
      return () => {
        offBusy();
        offSpeech();
      };
    },
    listMonitors: () => deps.locomotion.frame.listMonitors(),
    screenWindow: () => deps.locomotion.frame.frameWindow(),
    holdLocomotion: (holder, on, opts) => deps.locomotion.hold(holder, on, opts),
    holdPassthrough: (holder) => deps.hitTest.holdPassthrough(holder),
    holdGazeDisabled: (holder) => deps.gaze.holdDisabled(holder),
    holdNeutralFace: () => deps.renderer.showFace({ id: "neutral", transition_ms: 0 }),
    pushClimbStart: () => {
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "avatar.climb_start",
        ts: Date.now(),
        payload: { direction: "up", app: null, window_title: null },
      });
    },
    pushClimbEnd: () => {
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "avatar.climb_end",
        ts: Date.now(),
        payload: { direction: "up", app: null, window_title: null },
      });
    },
    revealStage,
    placeOnFloor: () => deps.locomotion.drop({ place: true }),
  };
  const entrance = createEntrance(entranceDeps);
  deps.register(() => {
    entrance.dispose();
    revealStage();
  });
  return entrance;
}
