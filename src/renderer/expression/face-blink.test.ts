/**
 * face-blink.test.ts — the sole writer of the lid expressions.
 *
 * Pins the override-compensating weight math and checks the real three-vrm
 * expression manager applies a wink at full weight over a blend override and
 * at zero under a block override.
 */

import { type VRM, VRMExpression, VRMExpressionManager } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { FaceSample } from "./emotion-crossfade";
import { type BlinkExpression, createFaceBlink, lidWeight, overrideBlinkSum } from "./face-blink";

describe("overrideBlinkSum", () => {
  it("sums blend weights and active block overrides from non-lid expressions", () => {
    const expressions: BlinkExpression[] = [
      { expressionName: "happy", overrideBlink: "blend", outputWeight: 0.45 },
      { expressionName: "sad", overrideBlink: "block", outputWeight: 0.2 },
      { expressionName: "angry", overrideBlink: "block", outputWeight: 0 },
      { expressionName: "relaxed", overrideBlink: "none", outputWeight: 1 },
      { expressionName: "blink", overrideBlink: "block", outputWeight: 1 },
    ];
    expect(overrideBlinkSum(expressions)).toBe(1.45);
  });
});

describe("lidWeight", () => {
  it("shows the ambient pulse while the face allows blink", () => {
    expect(lidWeight({ faceLid: 0, ambientPulse: 0.6, gate: 1, comp: 0, overrideSum: 0 })).toBe(
      0.6,
    );
  });

  it("gates ambient blink under suppress and composes floor and suppress lids over a blend override", () => {
    expect(lidWeight({ faceLid: 0, ambientPulse: 0.8, gate: 0, comp: 1, overrideSum: 0 })).toBe(0);
    expect(lidWeight({ faceLid: 0.5, ambientPulse: 0.8, gate: 0, comp: 1, overrideSum: 0 })).toBe(
      0.5,
    );
    expect(lidWeight({ faceLid: 0, ambientPulse: 0.5, gate: 1, comp: 1, overrideSum: 0.5 })).toBe(
      1,
    );
    expect(lidWeight({ faceLid: 1, ambientPulse: 0, gate: 0, comp: 1, overrideSum: 0.5 })).toBe(2);
  });

  it("blends a half-faded gate and comp between the ambient pulse and the override", () => {
    expect(
      lidWeight({ faceLid: 0, ambientPulse: 0.75, gate: 0.5, comp: 0.5, overrideSum: 0.5 }),
    ).toBe(0.5);
  });

  it("stays finite when a full block override leaves no multiplier", () => {
    const weight = lidWeight({ faceLid: 1, ambientPulse: 0, gate: 0, comp: 1, overrideSum: 1 });
    expect(weight).toBe(1);
    expect(Number.isFinite(weight)).toBe(true);
  });

  it("keeps the lid weight at v while comp fades under a full block override", () => {
    const weight = lidWeight({ faceLid: 1, ambientPulse: 0, gate: 0, comp: 0.99, overrideSum: 1 });
    expect(weight).toBe(1);
  });
});

describe("createFaceBlink — real three-vrm expression manager", () => {
  function setup(lidName: "blink" | "blinkLeft" = "blink") {
    const manager = new VRMExpressionManager();
    const blink = new VRMExpression(lidName);
    const happy = new VRMExpression("happy");
    manager.registerExpression(blink);
    manager.registerExpression(happy);
    let applied = 0;
    blink.addBind({
      applyWeight(weight: number) {
        applied = weight;
      },
      clearAppliedWeight() {},
    } as never);
    return { manager, blink, happy, applied: () => applied };
  }

  it("lands a suppress wink at 1 over a blend override and at 0 over a block override", () => {
    const { manager, happy, applied } = setup();
    happy.overrideBlink = "blend";
    happy.weight = 0.45;
    const sample: FaceSample = {
      nonLid: { happy: 0.45 },
      lids: { blink: 1 },
      gate: 0,
      comp: 1,
    };
    const vrm = { expressionManager: manager } as unknown as VRM;
    const faceBlink = createFaceBlink({
      getVrm: () => vrm,
      getElapsedMs: () => 0,
      sampleFace: () => sample,
    });

    faceBlink.setAmbient(0);
    faceBlink.step();
    manager.update();
    expect(applied()).toBeCloseTo(1, 5);

    happy.overrideBlink = "block";
    faceBlink.step();
    manager.update();
    expect(applied()).toBe(0);
  });

  it("lands a frame-1 suppress wink at 1 when the manager still holds the previous weight", () => {
    const { manager, happy, applied } = setup("blinkLeft");
    happy.overrideBlink = "blend";
    happy.weight = 0;
    const sample: FaceSample = {
      nonLid: { happy: 0.45 },
      lids: { blinkLeft: 1 },
      gate: 0,
      comp: 1,
    };
    const vrm = { expressionManager: manager } as unknown as VRM;
    const faceBlink = createFaceBlink({
      getVrm: () => vrm,
      getElapsedMs: () => 0,
      sampleFace: () => sample,
    });

    faceBlink.setAmbient(0);
    faceBlink.step();
    // The crossfade writes the sampled emotion key later in the same frame.
    manager.setValue("happy", 0.45);
    manager.update();
    expect(applied()).toBeCloseTo(1, 5);
  });
});

describe("createFaceBlink — a clip that holds the lids", () => {
  function setup() {
    const manager = new VRMExpressionManager();
    const blink = new VRMExpression("blink");
    manager.registerExpression(blink);
    const left = new VRMExpression("blinkLeft");
    manager.registerExpression(left);
    let applied = 0;
    blink.addBind({
      applyWeight(weight: number) {
        applied = weight;
      },
      clearAppliedWeight() {},
    } as never);
    let appliedLeft = 0;
    left.addBind({
      applyWeight(weight: number) {
        appliedLeft = weight;
      },
      clearAppliedWeight() {},
    } as never);
    const root = new THREE.Object3D();
    root.add(blink);
    const mixer = new THREE.AnimationMixer(root);
    const faceBlink = createFaceBlink({
      getVrm: () => ({ expressionManager: manager }) as unknown as VRM,
      getElapsedMs: () => 0,
      sampleFace: () => ({ nonLid: {}, lids: {}, gate: 1, comp: 0 }),
    });
    const shut = mixer.clipAction(
      new THREE.AnimationClip("doze", 1, [
        new THREE.NumberKeyframeTrack("VRMExpression_blink.weight", [0, 1], [1, 1]),
      ]),
    );
    const open = mixer.clipAction(new THREE.AnimationClip("watch", 1, []));
    /** One frame in the frame loop's order; the lid weight the model was drawn with. */
    const frame = () => {
      mixer.update(1 / 60);
      faceBlink.step();
      manager.update();
      const drawn = applied;
      faceBlink.restore();
      return drawn;
    };
    return { faceBlink, shut, open, frame, drawnLeft: () => appliedLeft };
  }

  it("adds no ambient blink of one eye to a lid the clip holds shut", () => {
    const h = setup();
    h.faceBlink.setAmbient(1);
    h.open.play();
    h.frame();
    const awake = h.drawnLeft();
    h.shut.reset().play();
    h.open.stop();
    h.frame();
    expect([awake, h.drawnLeft()]).toEqual([1, 0]);
  });

  it("keeps the lid shut while the clip holds it, and leaves nothing behind after it", () => {
    const h = setup();
    h.open.play();
    h.faceBlink.setAmbient(0.7);
    h.frame();
    h.shut.reset().play();
    h.open.stop();
    const held = Array.from({ length: 60 }, h.frame);
    h.faceBlink.setAmbient(0);
    h.open.reset().play();
    h.open.crossFadeFrom(h.shut, 0.2, false);
    const after = Array.from({ length: 30 }, h.frame);

    expect([held[0], held[1], held[59], after[29]]).toEqual([1, 1, 1, 0]);
  });
});
