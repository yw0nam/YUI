import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { MotionRegistry } from "../contract";
import type { ClipLibrary } from "./motion/clip/clip-library";
import { createMotionPlayback } from "./motion/playback/motion-playback";
import { createPinController, type PinController } from "./pin-controller";
import { cutPose } from "./pose-cut";

const motionOf = (id: string, kind: MotionRegistry[string]["kind"], priority: number) => ({
  vrma_path: `/motions/${id}.vrma`,
  kind,
  loop: true,
  priority,
  interrupt_policy: "replace" as const,
  fade_ms: 0,
  grounded: true,
});

const registry: MotionRegistry = {
  idle: motionOf("idle", "ambient", 0),
  window_sit: motionOf("window_sit", "state", 55),
  peek: motionOf("peek", "state", 55),
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function setup() {
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const clips = {
    load: async (path: string) => new THREE.AnimationClip(path, 1, []),
    isDead: () => false,
  };
  const vrm = { scene: new THREE.Object3D() } as unknown as VRM;
  const motion = createMotionPlayback({
    clips: clips as Pick<ClipLibrary, "load" | "isDead">,
    registry,
    heldPosture: () => null,
    log,
  });
  motion.onVrmLoaded(vrm);
  await flush();
  const pins = createPinController({
    log,
    mountWidth: () => 100,
    mountHeight: () => 100,
    viewWindow: () => null,
  });
  return { motion, pins };
}

describe("cutPose", () => {
  it.each([
    {
      id: "window_sit",
      pin: (pins: PinController) => pins.setPerchTarget({ edgeLocalYpx: 20 }),
    },
    {
      id: "peek",
      pin: (pins: PinController) => pins.setPeekTarget({ targetXpx: 75 }),
    },
  ])("ends a pinned $id state on the baseline before the frame is drawn", async ({ id, pin }) => {
    const { motion, pins } = await setup();
    pin(pins);
    motion.playMotion({ id });
    await flush();
    expect(motion.current()?.id).toBe(id);
    const drawnAs: Array<string | undefined> = [];

    await cutPose({
      pins,
      armchair: { cut: vi.fn() },
      rig: { step: vi.fn() },
      rootYaw: { setTarget: vi.fn() },
      motion,
      frameLoop: {
        drawCut: () => {
          drawnAs.push(motion.current()?.id);
        },
      },
    });

    expect(motion.current()?.id).toBe("idle");
    expect(drawnAs).toEqual(["idle"]);
  });
});
