/** Cuts her pose to standing at once, for a pose changed while her canvas is hidden. */

import type { ArmchairParticipant } from "./armchair/armchair";
import type { CameraRig } from "./camera/rig";
import type { FrameLoop } from "./frame-loop";
import type { MotionPlayback } from "./motion/playback/motion-playback";
import type { RootYaw } from "./motion/yaw/root-yaw";
import type { PinController } from "./pin-controller";

export interface PoseCutDeps {
  pins: Pick<PinController, "cut">;
  armchair: Pick<ArmchairParticipant, "cut">;
  rig: Pick<CameraRig, "step">;
  rootYaw: Pick<RootYaw, "setTarget">;
  motion: Pick<MotionPlayback, "endStateMotion" | "cutToBaseline">;
  frameLoop: Pick<FrameLoop, "drawCut">;
}

export async function cutPose(_deps: PoseCutDeps): Promise<void> {}
