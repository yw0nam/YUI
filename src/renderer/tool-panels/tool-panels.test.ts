/** Tests for src/renderer/tool-panels/tool-panels.ts — participant lifecycle, fading, arm IK, and pull-end handoff. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TOOL_KINDS, type ToolKind } from "../../contract";
import type { RenderEmotionSignal } from "../expression/emotion-resolver";
import type { FaceLease } from "../expression/face-leases";
import type { RenderMotionSignal, ResolvedMotion } from "../motion/playback/motion-controller";
import type { MotionChangeEvent, MotionClaim } from "../motion/playback/motion-playback";
import type { MarkKind, ToolPanelMarksPort } from "../reaction-marks/reaction-marks";
import type { ToolPanelPalette } from "./palette";
import { PANEL_ASPECT, type ToolPanelArtKit, type ToolPanelHandle } from "./panel-art";
import {
  CLIP_FPS,
  type Hand,
  type MarkSide,
  TOOL_PANELS_LAYER,
  type ToolPanelOutcome,
  type ToolPanelsPresentation,
} from "./presentation";
import type { ThemeSource } from "./theme";
import { createToolPanelsParticipant } from "./tool-panels";

const TEST_THEME: ThemeSource = {
  readPalette: () => ({ accent: "#d8933c", ringUnderStroke: "#32281f" }) as ToolPanelPalette,
  watch: () => () => {},
  toThreeColor: (css, out = new THREE.Color()) => out.setStyle(css),
};

function makeVrmRig(armScale = 1): {
  vrm: VRM;
  hips: THREE.Object3D;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  rightHand: THREE.Object3D;
  left: { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D };
} {
  const scene = new THREE.Group();
  const hips = new THREE.Object3D();
  hips.position.set(0, 1.0, 0);
  scene.add(hips);

  /** One arm hanging along its side, the left arm mirrored from the right along +X. */
  function makeArm(side: "right" | "left") {
    const sign = side === "left" ? 1 : -1;
    const upper = new THREE.Object3D();
    upper.position.set(0.12 * sign * armScale, 1.4, 0);
    const lower = new THREE.Object3D();
    lower.position.set(0.26 * sign * armScale, 0, 0);
    const hand = new THREE.Object3D();
    hand.position.set(0.24 * sign * armScale, 0, 0);
    const indexIntermediate = new THREE.Object3D();
    indexIntermediate.position.set(0.07 * sign * armScale, 0, 0);
    const indexDistal = new THREE.Object3D();
    indexDistal.position.set(0.03 * sign * armScale, 0, 0);

    scene.add(upper);
    upper.add(lower);
    lower.add(hand);
    hand.add(indexIntermediate);
    indexIntermediate.add(indexDistal);
    return { upper, lower, hand, indexIntermediate, indexDistal };
  }

  const right = makeArm("right");
  const left = makeArm("left");
  scene.updateMatrixWorld(true);

  const byName: Record<string, THREE.Object3D> = {
    hips,
    rightUpperArm: right.upper,
    rightLowerArm: right.lower,
    rightHand: right.hand,
    rightIndexIntermediate: right.indexIntermediate,
    rightIndexDistal: right.indexDistal,
    leftUpperArm: left.upper,
    leftLowerArm: left.lower,
    leftHand: left.hand,
    leftIndexIntermediate: left.indexIntermediate,
    leftIndexDistal: left.indexDistal,
  };
  const vrm = {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => byName[name] ?? null },
  } as unknown as VRM;
  return {
    vrm,
    hips,
    upper: right.upper,
    lower: right.lower,
    rightHand: right.hand,
    left: { upper: left.upper, lower: left.lower, hand: left.hand },
  };
}

/** A rotation mirrored across the YZ plane, what a mirrored clip applies to the left arm. */
function reflected(q: THREE.Quaternion): THREE.Quaternion {
  return new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
}

function makeFakeArtKit(
  initialWidth: number,
  onOutcome: (kind: ToolKind, outcome: ToolPanelOutcome) => void,
): ToolPanelArtKit {
  const sharedGeometry = new THREE.PlaneGeometry(1, 1);
  interface FakeEntry extends ToolPanelHandle {
    width: number;
    rippleAge: number | null;
    outcome: ToolPanelOutcome | null;
    marked: boolean;
  }
  const entries: FakeEntry[] = TOOL_KINDS.map((kind) => {
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
    const mesh = new THREE.Mesh(sharedGeometry, material);
    mesh.layers.set(TOOL_PANELS_LAYER);
    const group = new THREE.Group();
    group.layers.set(TOOL_PANELS_LAYER);
    group.visible = false;
    group.add(mesh);
    return {
      kind,
      group,
      material,
      width: initialWidth,
      rippleAge: null,
      outcome: null,
      marked: false,
    };
  });
  const map = new Map<ToolKind, FakeEntry>(entries.map((e) => [e.kind, e]));
  const lookup = (kind: ToolKind): FakeEntry => map.get(kind)!;
  const setPanelWidth = (kind: ToolKind, width: number, scaleFactor = 1): void => {
    const entry = lookup(kind);
    entry.width = width;
    const scaled = width * scaleFactor;
    entry.group.scale.set(scaled, scaled * PANEL_ASPECT, 1);
  };
  for (const entry of entries) setPanelWidth(entry.kind, initialWidth);

  return {
    panels: entries,
    byKind: lookup,
    setPanelWidth,
    setPalette: () => {},
    tick(dt) {
      for (const entry of entries) {
        if (entry.rippleAge === null) continue;
        entry.rippleAge += dt;
        if (entry.rippleAge > 0.48) entry.rippleAge = null;
      }
    },
    isAnimating: () => entries.some((e) => e.rippleAge !== null),
    isMarked: (kind) => lookup(kind).marked,
    anyMarked: () => entries.some((e) => e.marked),
    tap(kind) {
      lookup(kind).rippleAge = 0;
    },
    markOutcome(kind, outcome) {
      lookup(kind).outcome = outcome;
      onOutcome(kind, outcome);
    },
    setMarked(kind, marked) {
      lookup(kind).marked = marked;
    },
    clearEffects(kind) {
      const entry = lookup(kind);
      entry.rippleAge = null;
      entry.outcome = null;
      entry.marked = false;
    },
    dispose() {
      sharedGeometry.dispose();
      for (const entry of entries) entry.material.dispose();
    },
  };
}

function resolvedOf(id: string, kind: ResolvedMotion["kind"]): ResolvedMotion {
  return {
    id,
    vrma_path: `/motions/${id}.vrma`,
    loop: kind !== "oneshot",
    cycle: false,
    pingpong: false,
    loop_reps: 0,
    speed: 1,
    fade_ms: 200,
    kind,
    priority: kind === "ambient" ? 0 : kind === "state" ? 50 : 60,
    interrupt_policy: "ignore",
    root_lock_y: false,
    root_keep_xz: false,
    grounded: true,
    mirror: false,
    transient: false,
  };
}

function makeFakeMotion() {
  const listeners = new Set<(event: MotionChangeEvent) => void>();
  let current: ResolvedMotion | null = resolvedOf("idle", "ambient");
  let timeS: number | null = 0;
  let ignoreRequests = false;
  const played: RenderMotionSignal[] = [];
  const finished: Array<{ id: string; fadeMs?: number }> = [];

  const emit = (ev: MotionChangeEvent): void => {
    for (const listener of [...listeners]) listener(ev);
  };

  return {
    played,
    finished,
    setFrame(frame: number) {
      timeS = frame / CLIP_FPS;
    },
    setIgnoreRequests(ignore: boolean) {
      ignoreRequests = ignore;
    },
    emit,
    port: {
      playMotion(signal: RenderMotionSignal | null): MotionClaim | null {
        const next = signal ?? { id: "idle" };
        played.push({ ...next });
        if (ignoreRequests) return null;
        const prev = current?.id;
        const baseId = next.id.replace(/^tool_sit_/, "tool_");
        const nextKind: ResolvedMotion["kind"] =
          baseId === "tool_tap"
            ? "reactive"
            : baseId === "tool_pull" || baseId === "tool_push"
              ? "oneshot"
              : next.id === "idle"
                ? "ambient"
                : "state";
        current = resolvedOf(next.id, nextKind);
        timeS = 0;
        if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
        emit({ type: "started", motion: current });
        return { id: next.id, isActive: () => current?.id === next.id, release: () => false };
      },
      finishMotion(id: string, fadeMs?: number) {
        finished.push({ id, fadeMs });
        if (current?.id !== id) return;
        current = resolvedOf("thinking", "state");
        timeS = 0;
        emit({ type: "ended", id, reason: "finished" });
        emit({ type: "started", motion: current });
      },
      onMotionChange(listener: (event: MotionChangeEvent) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      current: () => current,
      currentTime: () => timeS,
    },
  };
}

/** Her face port: records the signals the reaction shows and the reveal pace it gives them back with. */
function makeFakeExpression() {
  const signals: RenderEmotionSignal[] = [];
  const releases: Array<number | undefined> = [];
  let heldByAnother = false;
  return {
    signals,
    releases,
    setHeldByAnother(next: boolean): void {
      heldByAnother = next;
    },
    port: {
      showIfResting(signal: RenderEmotionSignal): FaceLease | null {
        if (heldByAnother) return null;
        signals.push({ ...signal });
        return {
          release(revealMs?: number) {
            releases.push(revealMs);
          },
          releaseAfterHold() {},
        };
      },
    },
  };
}

/** The reaction marks' port: records which mark shows on which side and the latched hand it received. */
function makeFakeMarks() {
  const shown: Array<{ kind: MarkKind; side: MarkSide }> = [];
  const hidden: number[] = [];
  const hands: Hand[] = [];
  const port: ToolPanelMarksPort = {
    show(kind, side, hand) {
      shown.push({ kind, side });
      hands.push(hand);
    },
    hide() {
      hidden.push(1);
    },
  };
  return { shown, hidden, hands, port };
}

function createHarness(armScale = 1) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 400 / 600, 0.1, 20);
  camera.position.set(0, 1.3, 2.5);
  const motion = makeFakeMotion();
  const rotations: Array<{ bone: THREE.Object3D; delta: THREE.Quaternion }> = [];
  const gazeTargets: Array<THREE.Vector3 | null> = [];
  const expression = makeFakeExpression();
  const marks = makeFakeMarks();
  let kit: ToolPanelArtKit | null = null;
  const outcomes: Array<[ToolKind, ToolPanelOutcome]> = [];
  let seated = false;

  const participant = createToolPanelsParticipant({
    scene,
    camera,
    motion: motion.port,
    addRotation(bone, delta) {
      rotations.push({ bone, delta: delta.clone() });
    },
    setGazeWorldTarget(point) {
      gazeTargets.push(point ? point.clone() : null);
    },
    expression: expression.port,
    mountWidth: () => 400,
    mountHeight: () => 600,
    random: () => 0,
    createArtKit(width) {
      kit = makeFakeArtKit(width, (kind, outcome) => outcomes.push([kind, outcome]));
      return kit;
    },
    marks: marks.port,
    theme: TEST_THEME,
    isSeated: () => seated,
  });

  const rig = makeVrmRig(armScale);
  let elapsed = 0;
  const step = (dt: number): void => {
    elapsed += dt;
    participant.step({ vrm: rig.vrm, dt, elapsed });
  };

  return {
    scene,
    camera,
    motion,
    rotations,
    gazeTargets,
    expression,
    marks,
    rig,
    participant,
    kit: () => kit!,
    outcomes,
    step,
    setSeated(next: boolean) {
      seated = next;
    },
  };
}

function ringOpacity(scene: THREE.Scene): number {
  let maxOpacity = 0;
  scene.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      obj.geometry instanceof THREE.TorusGeometry &&
      obj.material instanceof THREE.MeshBasicMaterial
    ) {
      maxOpacity = Math.max(maxOpacity, obj.material.opacity);
    }
  });
  return maxOpacity;
}

function ringPosition(scene: THREE.Scene): THREE.Vector3 {
  let position = new THREE.Vector3();
  scene.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      obj.geometry instanceof THREE.TorusGeometry &&
      obj.material instanceof THREE.MeshBasicMaterial
    ) {
      position = obj.getWorldPosition(new THREE.Vector3());
    }
  });
  return position;
}

/** The held panel's place after an uninterrupted pull in the given posture. */
function frontPanel(seated: boolean, armScale = 1): THREE.Vector3 {
  const h = createHarness(armScale);
  h.setSeated(seated);
  h.participant.onVrmLoaded(h.rig.vrm);
  h.participant.setPresentation(present());
  h.motion.setFrame(26);
  h.step(0.05);
  h.motion.emit({ type: "ended", id: seated ? "tool_sit_pull" : "tool_pull", reason: "finished" });
  h.motion.setFrame(0);
  h.step(0.016);
  const position = h.kit().byKind("terminal").group.position.clone();
  h.participant.dispose();
  return position;
}

/** The held panel's place at the frame where the pull reaches her side. */
function sidePanel(seated: boolean): THREE.Vector3 {
  const h = createHarness();
  h.setSeated(seated);
  h.participant.onVrmLoaded(h.rig.vrm);
  h.participant.setPresentation(present());
  h.motion.setFrame(14);
  h.step(0.05);
  const position = h.kit().byKind("terminal").group.position.clone();
  h.participant.dispose();
  return position;
}

/** The seated ring's height over her live hips on arms scaled by `armScale`. */
function seatedRingHeight(armScale: number): number {
  const h = createHarness(armScale);
  h.setSeated(true);
  h.participant.onVrmLoaded(h.rig.vrm);
  h.participant.setPresentation(present());
  h.step(0.016);
  const height = ringPosition(h.scene).y - h.rig.hips.getWorldPosition(new THREE.Vector3()).y;
  h.participant.dispose();
  return height;
}

/** States that `pos` sits on the ring: as far from its centre, and as high, as a circling panel. */
function expectStartsOnRing(
  h: ReturnType<typeof createHarness>,
  pos: THREE.Vector3,
  hand: "right" | "left",
): void {
  const centre = ringPosition(h.scene);
  const pullRadial = Math.hypot(pos.x - centre.x, pos.z - centre.z);
  const pullHeight = pos.y;

  h.participant.setPresentation(null);
  h.step(0.25);
  h.participant.setPresentation(present({ hand, held: null }));
  h.step(0.016);
  const orbitCentre = ringPosition(h.scene);
  const orbitPanel = h.kit().byKind("terminal").group.position;

  expect(pullRadial).toBeCloseTo(
    Math.hypot(orbitPanel.x - orbitCentre.x, orbitPanel.z - orbitCentre.z),
    6,
  );
  expect(pullHeight).toBeCloseTo(orbitPanel.y, 6);
}

function present(overrides: Partial<ToolPanelsPresentation> = {}): ToolPanelsPresentation {
  return {
    kinds: ["terminal"],
    held: "terminal",
    reducedMotion: false,
    hand: "right",
    puzzle: "none",
    lookAtListener: false,
    ...overrides,
  };
}

/** Presents the held kind, finishes the pull, and enters the puzzled loop before its first frame. */
function reachPuzzledLoop() {
  const h = createHarness();
  h.participant.onVrmLoaded(h.rig.vrm);
  h.participant.setPresentation(present());
  h.motion.setFrame(26);
  h.step(0.05);
  h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
  h.participant.setPresentation(present({ puzzle: "puzzled" }));
  return h;
}

/** Steps the loop from f44 to f47, the crossing where her "hm?" face goes on. */
function crossPuzzledFace(h: ReturnType<typeof createHarness>): void {
  h.motion.setFrame(44);
  h.step(0.016);
  h.motion.setFrame(47);
  h.step(0.016);
}

/** Enters the loop, then leaves it at the f46 beat end into the first frame of tool_solved. */
function reachSolvedClip() {
  const h = reachPuzzledLoop();
  h.motion.setFrame(40);
  h.step(0.016);
  h.participant.setPresentation(present({ puzzle: "solved" }));
  h.motion.setFrame(48);
  h.step(0.016);
  return h;
}

describe("createToolPanelsParticipant", () => {
  it.each([
    { posture: "stands", seated: false, pull: "tool_pull" },
    { posture: "sits", seated: true, pull: "tool_sit_pull" },
  ])("keeps correcting the tapping arm past first contact while she $posture", ({
    seated,
    pull,
  }) => {
    const h = createHarness();
    h.setSeated(seated);
    h.participant.onVrmLoaded(h.rig.vrm);
    // The seated clips lean her shoulder back, as far as the held panel comes back.
    if (seated) h.rig.upper.position.z -= frontPanel(false).z - frontPanel(true).z;
    h.rig.upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
    h.rig.lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));

    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: pull, reason: "finished" });

    // Advance tool_tap past the first contact frame (14).
    h.motion.setFrame(10);
    h.step(0.05);
    h.motion.setFrame(15);
    h.step(0.05);

    h.rotations.length = 0;
    h.motion.setFrame(15.5);
    h.step(0.016);
    const upperEntry = h.rotations.find((r) => r.bone === h.rig.upper);
    const nextFrameAngle = upperEntry ? upperEntry.delta.angleTo(new THREE.Quaternion()) : 0;

    expect(h.motion.finished).toEqual([]);
    expect(nextFrameAngle).toBeGreaterThan(0.05);
    h.participant.dispose();
  });

  it("when tool_pull finishes between steps, the panel moves to front instead of staying in pull-drag", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());

    // Step at frame 16 (pull-drag, before PULL_FRONT_FRAME = 25), then pull ends before another step.
    h.motion.setFrame(16);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });

    // Next step runs under tool_tap at frame 0; the panel must sit at frontSpot, not sideCatch.
    h.motion.setFrame(0);
    h.step(0.016);

    const terminalPos = h.kit().byKind("terminal").group.position;
    expect(terminalPos.z).toBeGreaterThan(0.3);
    h.participant.dispose();
  });

  it("a presentation arriving during the 200 ms exit continues from the panel's current opacity", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present({ held: null }));

    h.step(0.25);
    const panel = h.kit().byKind("terminal");
    expect(panel.material.opacity).toBeCloseTo(0.9, 2);

    h.participant.setPresentation(null);
    h.step(0.025);
    const midExitOpacity = panel.material.opacity;
    expect(midExitOpacity).toBeGreaterThan(0.3);

    h.participant.setPresentation(present({ held: null }));
    h.step(0);
    expect(Math.abs(panel.material.opacity - midExitOpacity)).toBeLessThanOrEqual(0.02);

    h.step(0.016);
    expect(panel.material.opacity).toBeGreaterThanOrEqual(midExitOpacity);
    h.participant.dispose();
  });

  it("under reduced motion none of the three panels sits behind her and their positions stay fixed", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(
      present({ kinds: ["web", "terminal", "files"], held: "files", reducedMotion: true }),
    );
    h.step(0.05);

    const hipsPos = new THREE.Vector3();
    h.rig.vrm.humanoid.getNormalizedBoneNode("hips")!.getWorldPosition(hipsPos);
    const snapshot = TOOL_KINDS.map((kind) => h.kit().byKind(kind).group.position.clone());
    const frontDist = Math.max(...snapshot.map((pos) => pos.z - hipsPos.z));
    expect(frontDist).toBeGreaterThan(0);
    for (const pos of snapshot) {
      expect(pos.z).toBeGreaterThanOrEqual(hipsPos.z - frontDist * 0.6);
    }

    h.step(0.5);
    h.step(0.5);
    for (let i = 0; i < TOOL_KINDS.length; i++) {
      const after = h.kit().byKind(TOOL_KINDS[i]!).group.position;
      expect(after.x).toBeCloseTo(snapshot[i]!.x, 6);
      expect(after.y).toBeCloseTo(snapshot[i]!.y, 6);
      expect(after.z).toBeCloseTo(snapshot[i]!.z, 6);
    }
    h.participant.dispose();
  });

  it("100 ms into the 200 ms exit the ring opacity is below 20% of its full value", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present({ held: null }));

    h.step(0.25);
    const fullOpacity = ringOpacity(h.scene);
    expect(fullOpacity).toBeGreaterThan(0.5);

    h.participant.setPresentation(null);
    h.step(0.1);

    expect(ringOpacity(h.scene) / fullOpacity).toBeLessThan(0.2);
    h.participant.dispose();
  });

  it("clearing presentation mid-tap ramps the arm rotation down over 300 ms instead of dropping it at once", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.rig.upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
    h.rig.lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));

    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });

    const upperAngleOnStep = (dt: number): number => {
      h.rotations.length = 0;
      h.step(dt);
      const entry = h.rotations.find((r) => r.bone === h.rig.upper);
      return entry ? entry.delta.angleTo(new THREE.Quaternion()) : 0;
    };

    h.motion.setFrame(14);
    const beforeCut = upperAngleOnStep(0.05);
    expect(beforeCut).toBeGreaterThan(0.05);

    h.participant.setPresentation(null);
    const after50ms = upperAngleOnStep(0.05);
    const after300ms = upperAngleOnStep(0.25);

    expect(after50ms).toBeGreaterThan(0.05);
    expect(after50ms).toBeLessThan(beforeCut);
    expect(after300ms).toBe(0);
    h.participant.dispose();
  });

  it("replacing tool_tap with another motion ramps the arm rotation down over 300 ms", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.rig.upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
    h.rig.lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));

    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });

    const upperAngleOnStep = (dt: number): number => {
      h.rotations.length = 0;
      h.step(dt);
      const entry = h.rotations.find((r) => r.bone === h.rig.upper);
      return entry ? entry.delta.angleTo(new THREE.Quaternion()) : 0;
    };

    h.motion.setFrame(14);
    const beforeReplace = upperAngleOnStep(0.05);
    expect(beforeReplace).toBeGreaterThan(0.05);

    h.motion.emit({ type: "ended", id: "tool_tap", reason: "replaced" });
    const after50ms = upperAngleOnStep(0.05);
    const after300ms = upperAngleOnStep(0.25);

    expect(after50ms).toBeGreaterThan(0.05);
    expect(after50ms).toBeLessThan(beforeReplace);
    expect(after300ms).toBe(0);
    h.participant.dispose();
  });

  it("a pull starting during the null-cut release ramp keeps the arm rotation non-zero on its first frame", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.rig.upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
    h.rig.lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));

    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });

    h.motion.setFrame(14);
    h.step(0.05);
    h.participant.setPresentation(null);
    h.step(0.05);

    h.participant.setPresentation(present());
    h.motion.setFrame(0);
    h.rotations.length = 0;
    h.step(0.016);
    const upperEntry = h.rotations.find((r) => r.bone === h.rig.upper);
    const firstPullAngle = upperEntry ? upperEntry.delta.angleTo(new THREE.Quaternion()) : 0;

    expect(firstPullAngle).toBeGreaterThan(0.05);
    h.participant.dispose();
  });

  it("clearing presentation mid-pull keeps the panel at its previous frame position instead of jumping back", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());

    h.motion.setFrame(14);
    h.step(0.05);
    h.motion.setFrame(20);
    h.step(0.05);
    const beforeExit = h.kit().byKind("terminal").group.position.clone();

    h.participant.setPresentation(null);
    h.step(0.016);
    const afterExitStep = h.kit().byKind("terminal").group.position;

    expect(afterExitStep.distanceTo(beforeExit)).toBeLessThan(0.001);
    h.participant.dispose();
  });

  it("a steady ring is not converging; a newly joined kind converges and stops after 200 ms", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);

    h.participant.setPresentation(present({ held: null }));
    expect(h.participant.isConverging?.()).toBe(true);

    h.step(0.1);
    expect(h.participant.isConverging?.()).toBe(true);

    h.step(0.15);
    expect(h.participant.isConverging?.()).toBe(false);
    h.participant.dispose();
  });

  it("an ignored tool clip adds no arm rotation, clears panel gaze, and retries pull on a stable motion start", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.motion.setIgnoreRequests(true);

    h.participant.setPresentation(present());
    h.rotations.length = 0;
    h.gazeTargets.length = 0;
    h.step(0.05);

    expect(h.rotations).toEqual([]);
    expect(h.gazeTargets.at(-1)).toBeNull();
    expect(h.motion.played.map((s) => s.id)).toEqual(["tool_pull"]);

    h.motion.setIgnoreRequests(false);
    h.motion.emit({ type: "started", motion: resolvedOf("thinking", "state") });

    expect(h.motion.played.map((s) => s.id)).toEqual(["tool_pull", "tool_pull"]);
    h.participant.dispose();
  });

  it("forwards an outcome mark to the art kit once the model is loaded and ignores it before", () => {
    const h = createHarness();
    h.participant.setPresentation(present());

    h.participant.markOutcome("web", "failed");
    expect(h.outcomes).toEqual([]);

    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.markOutcome("web", "failed");
    h.participant.markOutcome("web", "done");

    expect(h.outcomes).toEqual([
      ["web", "failed"],
      ["web", "done"],
    ]);
    h.participant.dispose();
  });

  it("a presentation set before VRM load shows after onVrmLoaded, and onVrmDisposed removes objects and clears gaze", () => {
    const h = createHarness();
    h.participant.setPresentation(present());
    expect(h.scene.children).toHaveLength(0);

    h.participant.onVrmLoaded(h.rig.vrm);
    h.motion.emit({ type: "started", motion: resolvedOf("idle", "ambient") });
    h.step(0.05);

    expect(h.scene.children).toHaveLength(1);
    expect(h.kit().byKind("terminal").group.visible).toBe(true);
    expect(h.gazeTargets.at(-1)).not.toBeNull();

    h.gazeTargets.length = 0;
    h.participant.onVrmDisposed();

    expect(h.scene.children).toHaveLength(0);
    expect(h.gazeTargets.at(-1)).toBeNull();
    h.participant.dispose();
  });

  it("plays the three tool clips with the hand's mirror flag", () => {
    const playedFor = (hand: "right" | "left"): Array<[string, boolean | undefined]> => {
      const h = createHarness();
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(present({ hand }));
      h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
      h.participant.setPresentation(present({ hand, held: null }));
      const played = h.motion.played.map((s): [string, boolean | undefined] => [s.id, s.mirror]);
      h.participant.dispose();
      return played;
    };

    expect(playedFor("left")).toEqual([
      ["tool_pull", true],
      ["tool_tap", true],
      ["tool_push", true],
    ]);
    expect(playedFor("right")).toEqual([
      ["tool_pull", false],
      ["tool_tap", false],
      ["tool_push", false],
    ]);
  });

  it("plays the seated twin clips with the hand's mirror flag while she sits", () => {
    const playedFor = (hand: "right" | "left"): Array<[string, boolean | undefined]> => {
      const h = createHarness();
      h.setSeated(true);
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(present({ hand }));
      h.motion.emit({ type: "ended", id: "tool_sit_pull", reason: "finished" });
      h.participant.setPresentation(present({ hand, held: null }));
      const played = h.motion.played.map((s): [string, boolean | undefined] => [s.id, s.mirror]);
      h.participant.dispose();
      return played;
    };

    expect(playedFor("left")).toEqual([
      ["tool_sit_pull", true],
      ["tool_sit_tap", true],
      ["tool_sit_push", true],
    ]);
    expect(playedFor("right")).toEqual([
      ["tool_sit_pull", false],
      ["tool_sit_tap", false],
      ["tool_sit_push", false],
    ]);
  });

  it("re-pulls and lands at the front spot of the posture she ends in when the seat changes mid-pull either way", () => {
    const changeSeat = (seated: boolean) => {
      const h = createHarness();
      h.setSeated(seated);
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(present());
      h.motion.setFrame(10);
      h.step(0.05);

      h.setSeated(!seated);
      h.motion.port.playMotion(seated ? null : { id: "window_sit" });
      h.motion.setFrame(16);
      h.step(0.05);
      h.motion.emit({
        type: "ended",
        id: seated ? "tool_pull" : "tool_sit_pull",
        reason: "finished",
      });
      h.motion.setFrame(0);
      h.step(0.016);
      const result = {
        played: h.motion.played.map((signal) => signal.id),
        front: h.kit().byKind("terminal").group.position.clone(),
      };
      h.participant.dispose();
      return result;
    };

    const satDown = changeSeat(false);
    expect(satDown.played).toEqual(["tool_pull", "window_sit", "tool_sit_pull", "tool_sit_tap"]);
    expect(satDown.front.distanceTo(frontPanel(true))).toBeLessThan(0.0001);

    const stoodUp = changeSeat(true);
    expect(stoodUp.played).toEqual(["tool_sit_pull", "idle", "tool_pull", "tool_tap"]);
    expect(stoodUp.front.distanceTo(frontPanel(false))).toBeLessThan(0.0001);
  });

  it("hangs the seated ring over her live hips and behind the standing spot, standing on the root", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    const finishPull = (seated: boolean): void => {
      h.setSeated(seated);
      h.participant.setPresentation(present());
      h.motion.setFrame(26);
      h.step(0.05);
      h.motion.emit({
        type: "ended",
        id: seated ? "tool_sit_pull" : "tool_pull",
        reason: "finished",
      });
      h.motion.setFrame(0);
      h.step(0.016);
    };

    finishPull(false);
    const restHips = h.rig.hips.getWorldPosition(new THREE.Vector3());
    const standingRing = ringPosition(h.scene);
    const standingPanel = h.kit().byKind("terminal").group.position.clone();

    h.participant.setPresentation(null);
    h.step(0.25);
    finishPull(true);
    const seatedHips = h.rig.hips.getWorldPosition(new THREE.Vector3());
    const seatedRing = ringPosition(h.scene);
    const seatedPanel = h.kit().byKind("terminal").group.position.clone();

    // Over her live hips the seated ring stands higher than the standing ring does over rest hips.
    expect(seatedRing.y - seatedHips.y).toBeGreaterThan(standingRing.y - restHips.y);
    // In the hips' frame, the seated held panel stands further back than the standing one.
    expect(seatedPanel.z - seatedHips.z).toBeLessThan(standingPanel.z - restHips.z);

    // The ring lift and the panel lean grow with her arm length.
    expect(seatedRingHeight(1.2) / (seatedRing.y - seatedHips.y)).toBeCloseTo(1.2, 2);
    expect(
      frontPanel(false, 1.2).distanceTo(frontPanel(true, 1.2)) /
        standingPanel.distanceTo(seatedPanel),
    ).toBeCloseTo(1.2, 2);

    // Moving the root and dropping the live hips moves the seated ring and held panel with the hips.
    const rootMove = new THREE.Vector3(0.3, 0.2, -0.4);
    h.rig.vrm.scene.position.copy(rootMove);
    h.rig.hips.position.y -= 0.44;
    h.step(0.016);
    const movedHips = h.rig.hips.getWorldPosition(new THREE.Vector3());
    const hipsMove = movedHips.clone().sub(seatedHips);
    expect(ringPosition(h.scene).clone().sub(seatedRing).distanceTo(hipsMove)).toBeLessThan(0.0001);
    expect(
      h.kit().byKind("terminal").group.position.clone().sub(seatedPanel).distanceTo(hipsMove),
    ).toBeLessThan(0.0001);

    // Standing again, ring and held panel follow the root only, not the dropped live hips.
    h.participant.setPresentation(null);
    h.step(0.25);
    finishPull(false);
    expect(ringPosition(h.scene).clone().sub(standingRing).distanceTo(rootMove)).toBeLessThan(
      0.0001,
    );
    expect(
      h.kit().byKind("terminal").group.position.clone().sub(standingPanel).distanceTo(rootMove),
    ).toBeLessThan(0.0001);
    h.participant.dispose();
  });

  it("brings the seated side spot back as far as the front spot", () => {
    expect(sidePanel(false).z - sidePanel(true).z).toBeCloseTo(
      frontPanel(false).z - frontPanel(true).z,
      6,
    );
  });

  it("centres the seated ring on her hips on a model whose rest hips stand off its root", () => {
    const h = createHarness();
    h.rig.hips.position.set(0.01, 1.0, 0.03);
    h.participant.onVrmLoaded(h.rig.vrm);
    // A loaded clip carries its hips over the root.
    h.rig.hips.position.set(0, 0.56, 0);

    h.setSeated(true);
    h.participant.setPresentation(present());
    h.step(0.05);

    const { x, z } = ringPosition(h.scene);
    expect([x, z]).toEqual([0, 0]);
    h.participant.dispose();
  });

  it("holds the ring and panels in place through the 200 ms exit when the seat goes", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.rig.vrm.scene.position.set(0.3, 0.2, -0.4);
    h.rig.hips.position.y = 0.56;
    h.setSeated(true);
    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_sit_pull", reason: "finished" });
    h.motion.setFrame(0);
    h.step(0.016);
    const ringBefore = ringPosition(h.scene);
    const panelBefore = h.kit().byKind("terminal").group.position.clone();

    h.setSeated(false);
    h.participant.setPresentation(null);
    h.step(0.1);

    expect(ringPosition(h.scene).distanceTo(ringBefore)).toBeLessThan(0.0001);
    expect(h.kit().byKind("terminal").group.position.distanceTo(panelBefore)).toBeLessThan(0.0001);
    h.participant.dispose();
  });

  it("starts a second pull in the same tick on the ring", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());
    h.motion.port.playMotion({ id: "window_sit" });
    h.motion.setFrame(0);
    h.step(0.016);

    const pos = h.kit().byKind("terminal").group.position.clone();
    expect(h.motion.played.map((signal) => signal.id)).toEqual([
      "tool_pull",
      "window_sit",
      "tool_pull",
    ]);
    expectStartsOnRing(h, pos, "right");
    h.participant.dispose();
  });

  it("starts from the ring when the first pull of the other hand is cut before a frame", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.participant.setPresentation(null);
    h.step(0.25);

    h.participant.setPresentation(present({ hand: "left" }));
    h.motion.port.playMotion({ id: "window_sit" });
    h.motion.setFrame(0);
    h.step(0.016);

    const pos = h.kit().byKind("terminal").group.position.clone();
    expectStartsOnRing(h, pos, "left");
    h.participant.dispose();
  });

  it("starts a re-pull from the panel's place on the seated ring", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());
    h.motion.setFrame(10);
    h.step(0.05);
    const before = h.kit().byKind("terminal").group.position.clone();

    h.setSeated(true);
    h.motion.port.playMotion({ id: "window_sit" });
    h.motion.setFrame(0);
    h.step(0.016);

    expect(h.kit().byKind("terminal").group.position.distanceTo(before)).toBeLessThan(0.0001);
    h.participant.dispose();
  });

  it("builds the seated placement anew on a model swap while she sits", () => {
    const runSeatedPull = (h: ReturnType<typeof createHarness>, vrm: VRM) => {
      h.motion.port.playMotion(null);
      h.motion.setFrame(10);
      h.participant.step({ vrm, dt: 0.05, elapsed: 0.05 });
      h.motion.port.playMotion({ id: "window_sit" });
      h.motion.setFrame(0);
      h.participant.step({ vrm, dt: 0.016, elapsed: 0.066 });
      const result = {
        panel: h.kit().byKind("terminal").group.position.clone(),
        ring: ringPosition(h.scene),
      };
      h.participant.dispose();
      return result;
    };

    const swappedRig = makeVrmRig(1.2);
    const swapped = createHarness();
    swapped.setSeated(true);
    swapped.participant.onVrmLoaded(swapped.rig.vrm);
    swapped.participant.setPresentation(present());
    swapped.participant.onVrmDisposed();
    swapped.participant.onVrmLoaded(swappedRig.vrm);
    const afterSwap = runSeatedPull(swapped, swappedRig.vrm);

    const fresh = createHarness();
    fresh.setSeated(true);
    fresh.participant.setPresentation(present());
    fresh.participant.onVrmLoaded(swappedRig.vrm);
    const fromFresh = runSeatedPull(fresh, swappedRig.vrm);

    expect(afterSwap.panel.distanceTo(fromFresh.panel)).toBeLessThan(0.0001);
    expect(afterSwap.ring.distanceTo(fromFresh.ring)).toBeLessThan(0.0001);
  });

  it("hiding the panels finishes the seated tool clip that plays", () => {
    const h = createHarness();
    h.setSeated(true);
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present());
    h.participant.setPresentation(null);

    expect(h.motion.finished).toEqual([{ id: "tool_sit_pull", fadeMs: 300 }]);
    h.participant.dispose();
  });

  it("opens the left ring where the right ring opens, mirrored", () => {
    const opening = (hand: "right" | "left"): Map<ToolKind, THREE.Vector3> => {
      const h = createHarness();
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(present({ hand, kinds: [...TOOL_KINDS], held: "web" }));
      h.step(0);
      const positions = new Map(
        TOOL_KINDS.map((kind) => [kind, h.kit().byKind(kind).group.position.clone()]),
      );
      h.participant.dispose();
      return positions;
    };

    const right = opening("right");
    const left = opening("left");

    for (const kind of TOOL_KINDS) {
      if (kind === "web") continue;
      expect(left.get(kind)!.x).toBeCloseTo(-right.get(kind)!.x, 6);
      expect(left.get(kind)!.y).toBeCloseTo(right.get(kind)!.y, 6);
      expect(left.get(kind)!.z).toBeCloseTo(right.get(kind)!.z, 6);
    }
  });

  it("with the left hand the pulled panel stands where the right-hand panel does, mirrored", () => {
    const pulledPanel = (hand: "right" | "left"): THREE.Vector3 => {
      const h = createHarness();
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(present({ hand }));
      h.motion.setFrame(26);
      h.step(0.05);
      h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
      h.motion.setFrame(0);
      h.step(0.016);
      const position = h.kit().byKind("terminal").group.position.clone();
      h.participant.dispose();
      return position;
    };

    const right = pulledPanel("right");
    const left = pulledPanel("left");

    expect(left.x).toBeCloseTo(-right.x, 3);
    expect(left.y).toBeCloseTo(right.y, 3);
    expect(left.z).toBeCloseTo(right.z, 3);
  });

  it("with the left hand the arm correction turns the left arm and no right-arm bone", () => {
    const upperDeltaFor = (hand: "right" | "left"): THREE.Quaternion => {
      const h = createHarness();
      h.participant.onVrmLoaded(h.rig.vrm);
      const pose = {
        upper: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ")),
        lower: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ")),
      };
      if (hand === "right") {
        h.rig.upper.quaternion.copy(pose.upper);
        h.rig.lower.quaternion.copy(pose.lower);
      } else {
        h.rig.left.upper.quaternion.copy(reflected(pose.upper));
        h.rig.left.lower.quaternion.copy(reflected(pose.lower));
      }
      h.participant.setPresentation(present({ hand }));
      h.motion.setFrame(14);
      h.step(0.05);
      const bone = hand === "right" ? h.rig.upper : h.rig.left.upper;
      const entry = h.rotations.find((r) => r.bone === bone);
      const rightArmTurns = h.rotations.filter(
        (r) => r.bone === h.rig.upper || r.bone === h.rig.lower || r.bone === h.rig.rightHand,
      );
      if (hand === "left") expect(rightArmTurns).toEqual([]);
      h.participant.dispose();
      return entry!.delta.clone();
    };

    const right = upperDeltaFor("right");
    const left = upperDeltaFor("left");
    const expected = reflected(right);
    if (left.dot(expected) < 0) expected.set(-expected.x, -expected.y, -expected.z, -expected.w);

    expect(Math.abs(left.x - expected.x)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(left.y - expected.y)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(left.z - expected.z)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(left.w - expected.w)).toBeLessThanOrEqual(1e-6);
  });

  it("keeps the hand in use while a ring shows, and adopts the new hand on the next ring", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present({ hand: "right" }));
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
    h.motion.setFrame(0);
    h.step(0.016);
    const rightFront = h.kit().byKind("terminal").group.position.clone();

    h.participant.setPresentation(present({ hand: "left" }));
    h.step(0.016);
    expect(h.kit().byKind("terminal").group.position.distanceTo(rightFront)).toBeLessThan(0.001);
    expect(h.motion.played).toHaveLength(2);

    h.participant.setPresentation(null);
    h.step(0.25);
    h.participant.setPresentation(present({ hand: "left" }));

    const pull = h.motion.played.at(-1)!;
    expect([pull.id, pull.mirror]).toEqual(["tool_pull", true]);

    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
    h.motion.setFrame(0);
    h.step(0.016);
    const leftFront = h.kit().byKind("terminal").group.position;
    expect(leftFront.x).toBeCloseTo(-rightFront.x, 3);
    expect(leftFront.y).toBeCloseTo(rightFront.y, 3);
    expect(leftFront.z).toBeCloseTo(rightFront.z, 3);
    h.participant.dispose();
  });

  it("under reduced motion the left-hand panels stand at the right-hand positions mirrored, with no clip", () => {
    const restingPanels = (hand: "right" | "left"): THREE.Vector3[] => {
      const h = createHarness();
      h.participant.onVrmLoaded(h.rig.vrm);
      h.participant.setPresentation(
        present({ kinds: [...TOOL_KINDS], held: "files", reducedMotion: true, hand }),
      );
      h.step(0.05);
      const positions = TOOL_KINDS.map((kind) => h.kit().byKind(kind).group.position.clone());
      expect(h.motion.played).toEqual([]);
      h.participant.dispose();
      return positions;
    };

    const right = restingPanels("right");
    const left = restingPanels("left");

    for (let i = 0; i < TOOL_KINDS.length; i++) {
      expect(left[i]!.x).toBeCloseTo(-right[i]!.x, 3);
      expect(left[i]!.y).toBeCloseTo(right[i]!.y, 3);
      expect(left[i]!.z).toBeCloseTo(right[i]!.z, 3);
    }
  });

  it("a puzzled tap contact at f15 adds one ripple on the held panel", () => {
    const h = reachPuzzledLoop();

    h.motion.setFrame(14);
    h.step(0.016);
    expect(h.kit().isAnimating()).toBe(false);

    h.motion.setFrame(15);
    h.step(0.016);
    expect(h.kit().isAnimating()).toBe(true);
    h.participant.dispose();
  });

  it("a solved tap contact at f47 adds one ripple on the held panel", () => {
    const h = reachPuzzledLoop();
    h.participant.setPresentation(present({ puzzle: "solved" }));
    h.motion.setFrame(44);
    h.step(0.016);

    // Crossing the beat end f46 starts tool_solved; its own f47 contact comes two frames later.
    h.motion.setFrame(47);
    h.step(0.016);
    expect(h.motion.played.at(-1)?.id).toBe("tool_solved");
    h.motion.setFrame(46);
    h.step(0.016);
    expect(h.kit().isAnimating()).toBe(false);

    h.motion.setFrame(47);
    h.step(0.016);
    expect(h.kit().isAnimating()).toBe(true);
    h.participant.dispose();
  });

  it("her gaze leaves the held panel in the puzzled head tilt and returns to it by f110", () => {
    const h = reachPuzzledLoop();

    h.motion.setFrame(60);
    h.step(0.016);
    expect(h.gazeTargets.at(-1)).toBeNull();

    h.motion.setFrame(110);
    h.step(0.016);
    expect(h.gazeTargets.at(-1)).toEqual(h.kit().byKind("terminal").group.position);
    h.participant.dispose();
  });

  it("looks at the user while her speech is owed, tapping a panel or holding none, and clear under reduced motion", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    const camera = new THREE.Vector3(0, 1.3, 2.5);

    h.participant.setPresentation(present());
    h.motion.setFrame(26);
    h.step(0.05);
    h.motion.emit({ type: "ended", id: "tool_pull", reason: "finished" });
    h.motion.setFrame(26);
    h.step(0.05);
    expect(h.motion.played.at(-1)?.id).toBe("tool_tap");
    expect(h.gazeTargets.at(-1)).toEqual(h.kit().byKind("terminal").group.position);

    h.participant.setPresentation(present({ lookAtListener: true }));
    h.step(0.05);
    expect(h.gazeTargets.at(-1)).toEqual(camera);

    h.participant.setPresentation(present({ lookAtListener: false }));
    h.step(0.05);
    expect(h.gazeTargets.at(-1)).toEqual(h.kit().byKind("terminal").group.position);

    h.participant.setPresentation(present({ held: null, lookAtListener: true }));
    h.step(0.05);
    expect(h.gazeTargets.at(-1)).toEqual(camera);

    h.participant.setPresentation(present({ reducedMotion: true, lookAtListener: true }));
    h.step(0.05);
    expect(h.gazeTargets.at(-1)).toBeNull();
    h.participant.dispose();
  });

  it("the question mark shows on the free hand by f70, hides by f100 and shows on the held hand by f160", () => {
    const h = reachPuzzledLoop();

    h.motion.setFrame(70);
    h.step(0.016);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "question", side: "free" });

    const hiddenBefore = h.marks.hidden.length;
    h.motion.setFrame(100);
    h.step(0.016);
    expect(h.marks.hidden.length).toBeGreaterThan(hiddenBefore);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "question", side: "free" });

    h.motion.setFrame(160);
    h.step(0.016);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "question", side: "held" });
    h.participant.dispose();
  });

  it("her face at f46 is curious, and tool_solved takes it back with 250", () => {
    const h = reachPuzzledLoop();
    crossPuzzledFace(h);
    expect(h.expression.signals).toEqual([{ id: "curious", intensity: 1, transition_ms: 250 }]);

    h.participant.setPresentation(present({ puzzle: "solved" }));
    h.motion.setFrame(50);
    h.step(0.016);
    h.motion.setFrame(100);
    h.step(0.016);

    expect(h.motion.played.at(-1)?.id).toBe("tool_solved");
    expect(h.expression.releases).toEqual([250]);
    h.participant.dispose();
  });

  it("at f128 she shows happy at 0.6 and gives it back 1.5 s later at the default pace", () => {
    const h = reachSolvedClip();

    h.motion.setFrame(128);
    h.step(0.016);
    expect(h.expression.signals).toEqual([{ id: "happy", intensity: 0.6, transition_ms: 250 }]);
    expect(h.expression.releases).toEqual([]);

    h.step(1.4);
    expect(h.expression.releases).toEqual([]);
    h.step(0.2);
    expect(h.expression.releases).toEqual([undefined]);
    h.participant.dispose();
  });

  it("the happy hold expires on its own at f173", () => {
    const h = reachSolvedClip();

    h.motion.setFrame(128);
    h.step(0.016);
    expect(h.expression.releases).toEqual([]);

    for (let frame = 129; frame <= 172; frame++) {
      h.motion.setFrame(frame);
      h.step(1 / 30);
    }
    expect(h.expression.releases).toEqual([]);

    h.motion.setFrame(173);
    h.step(1 / 30);
    expect(h.expression.releases).toEqual([undefined]);
    h.participant.dispose();
  });

  it("a face someone else holds wins, while the question mark still shows", () => {
    const h = reachPuzzledLoop();
    h.expression.setHeldByAnother(true);

    crossPuzzledFace(h);
    expect(h.expression.signals).toEqual([]);

    h.motion.setFrame(70);
    h.step(0.016);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "question", side: "free" });

    h.participant.setPresentation(present({ puzzle: "solved" }));
    h.motion.setFrame(50);
    h.step(0.016);
    h.motion.setFrame(100);
    h.step(0.016);
    h.motion.setFrame(130);
    h.step(0.016);

    expect(h.motion.played.at(-1)?.id).toBe("tool_solved");
    expect(h.expression.signals).toEqual([]);
    h.participant.dispose();
  });

  it("tool_solved at f20 shows the light bulb beside her free hand", () => {
    const h = reachSolvedClip();

    h.motion.setFrame(20);
    h.step(0.016);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "bulb", side: "free" });
    h.participant.dispose();
  });

  it("passes the ring's left hand on Puzzled marks, also when the presentation is set before the model loads", () => {
    const beforeLoad = createHarness();
    beforeLoad.participant.setPresentation(
      present({ hand: "left", puzzle: "solved", reducedMotion: true }),
    );
    beforeLoad.participant.onVrmLoaded(beforeLoad.rig.vrm);
    beforeLoad.step(0.016);
    expect(beforeLoad.marks.hands.at(-1)).toBe("left");
    beforeLoad.participant.dispose();

    const afterLoad = createHarness();
    afterLoad.participant.onVrmLoaded(afterLoad.rig.vrm);
    afterLoad.participant.setPresentation(
      present({ hand: "left", puzzle: "solved", reducedMotion: true }),
    );
    afterLoad.step(0.016);
    expect(afterLoad.marks.hands.at(-1)).toBe("left");
    afterLoad.participant.dispose();
  });

  it("pushing the panel back mid-loop hides the marks and gives the puzzled lease back once with 250", () => {
    const h = reachPuzzledLoop();
    crossPuzzledFace(h);
    expect(h.expression.releases).toEqual([]);

    h.participant.setPresentation(present({ held: null }));
    h.step(0.016);

    expect(h.marks.hidden.length).toBeGreaterThan(0);
    expect(h.expression.releases).toEqual([250]);
    h.participant.dispose();
  });

  it("a cut during the live happy hold gives that lease back with 250", () => {
    const h = reachSolvedClip();

    h.motion.setFrame(128);
    h.step(0.016);
    expect(h.expression.releases).toEqual([]);

    h.participant.setPresentation(null);
    h.step(0.016);
    expect(h.expression.releases).toEqual([250]);
    h.participant.dispose();
  });

  it("a held-kind swap mid-loop cuts the reaction", () => {
    const h = reachPuzzledLoop();
    crossPuzzledFace(h);

    h.participant.setPresentation(present({ kinds: ["terminal", "web"], held: "web" }));
    h.step(0.016);

    expect(h.marks.hidden.length).toBeGreaterThan(0);
    expect(h.expression.releases).toEqual([250]);
    h.participant.dispose();
  });

  it("under reduced motion her puzzled face shows at once and the question mark follows the loop clock", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present({ reducedMotion: true, puzzle: "puzzled" }));
    h.step(0.016);

    expect(h.motion.played).toEqual([]);
    expect(h.expression.signals).toEqual([{ id: "curious", intensity: 1, transition_ms: 250 }]);
    expect(h.marks.shown).toEqual([]);

    for (let i = 0; i < 112; i++) h.step(1 / 60);
    expect(h.marks.shown.at(-1)).toEqual({ kind: "question", side: "free" });
    h.participant.dispose();
  });

  it("under reduced motion a solved call shows the light bulb and the happy face", () => {
    const h = createHarness();
    h.participant.onVrmLoaded(h.rig.vrm);
    h.participant.setPresentation(present({ reducedMotion: true, puzzle: "puzzled" }));
    h.step(0.016);

    h.participant.setPresentation(present({ reducedMotion: true, puzzle: "solved" }));
    h.step(1 / 60);

    expect(h.marks.shown.at(-1)).toEqual({ kind: "bulb", side: "free" });
    expect(h.expression.signals.at(-1)).toEqual({
      id: "happy",
      intensity: 0.6,
      transition_ms: 250,
    });
    h.participant.dispose();
  });
});
