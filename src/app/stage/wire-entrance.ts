/** wires the launch Entrance into the pet window: the once-per-process launch claim and the stage holds around the climb. */

import type { EntranceConfig } from "../../config/validators/avatar/types";
import type { EventBus } from "../../dispatcher/core/event-bus";
import type { BottomEdgeDeps, Entrance } from "../../features/entrance";
import type { EffectiveHold } from "../../features/step-aside";
import type { Renderer } from "../../renderer";
import type { wireLocomotion } from "./wire-locomotion";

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

export async function claimEntranceLaunch(_opts?: {
  storage?: Pick<Storage, "getItem" | "setItem">;
  readAppStartedAt?: () => Promise<number>;
}): Promise<boolean> {
  return false;
}

export function wireEntrance(_deps: WireEntranceDeps): Entrance {
  return {
    reserve() {},
    async start() {},
    isRunning: () => false,
    dispose() {},
  };
}
