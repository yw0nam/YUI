/** Per-kind slot placement: waist-ring cruise, single-panel pull slide, front hold, and return flight. */

import * as THREE from "three";
import { TOOL_KINDS, type ToolKind } from "../../contract";
import { clamp01, easeInOut, easeOut, wrapAngle } from "./easing";
import type { ToolPanelArtKit } from "./panel-art";
import type { Hand } from "./presentation";
import {
  PULL_FRONT_FRAME,
  PULL_SIDE_FRAME,
  PUSH_DRAG_START_FRAME,
  PUSH_RELEASE_FRAME,
  type ToolClipId,
} from "./presentation";
import {
  outwardQuat,
  type PanelPlacement,
  RING_ANGULAR_SPEED,
  restOrbitAngle,
  ringPoint,
  slotOffset,
} from "./ring-layout";

const RETURN_FLIGHT_BASE_S = 0.45;
const RETURN_FLIGHT_ARC_S = 0.5;
const MARKED_WIDTH_SCALE = 1.18;

type SlotMode =
  | "orbit"
  | "pull-approach"
  | "pull-drag"
  | "front"
  | "push-drag"
  | "flight"
  | "frozen";

interface ReturnFlight {
  startAngle: number;
  delta0: number;
  orbit0: number;
  from: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromWidth: number;
  elapsedS: number;
  durationS: number;
}

interface PullSlide {
  startAngle: number;
  deltaAngle: number;
  startLift: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromWidth: number;
}

interface OrbitSlot {
  readonly kind: ToolKind;
  slotOffset: number;
  mode: SlotMode;
  pullSlide: PullSlide | null;
  flight: ReturnFlight | null;
  /** Whether the panel has been drawn at its current place yet. */
  placed: boolean;
}

export interface SlotMotion {
  activeKind(): ToolKind | null;
  beginPull(
    kind: ToolKind,
    placement: PanelPlacement,
    artKit: ToolPanelArtKit | null,
    origin: THREE.Vector3,
    cameraPosition: THREE.Vector3,
  ): void;
  lockActiveFront(): void;
  beginPush(): void;
  freezeForExit(): void;
  returnKind(
    kind: ToolKind,
    placement: PanelPlacement | null,
    artKit: ToolPanelArtKit | null,
    origin: THREE.Vector3,
  ): void;
  resetKind(kind: ToolKind): void;
  resetAllToOrbit(): void;
  reset(hand: Hand): void;
  step(opts: {
    dt: number;
    spinOrbit: boolean;
    standingAngle: number | null;
    activeClip: ToolClipId | null;
    clipFrame: number;
    placement: PanelPlacement;
    artKit: ToolPanelArtKit;
    origin: THREE.Vector3;
    cameraPosition: THREE.Vector3;
    scaleFactorFor: (kind: ToolKind) => number;
  }): void;
  isMoving(): boolean;
}

/** Owns the orbit angle and each panel's motion between the ring and her hand. */
export function createSlotMotion(): SlotMotion {
  const slots: OrbitSlot[] = TOOL_KINDS.map((kind) => ({
    kind,
    slotOffset: slotOffset(kind, "right"),
    mode: "orbit",
    pullSlide: null,
    flight: null,
    placed: false,
  }));
  const byKind = new Map<ToolKind, OrbitSlot>(slots.map((s) => [s.kind, s]));

  let orbitAngle = restOrbitAngle("right");
  let activeSlot: OrbitSlot | null = null;

  const frontWorld = new THREE.Vector3();
  const sideWorld = new THREE.Vector3();
  const sideRingPos = new THREE.Vector3();
  const sideLift = new THREE.Vector3();
  const flightLift = new THREE.Vector3();
  const scratchPos = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();

  function resetSlot(slot: OrbitSlot): void {
    slot.mode = "orbit";
    slot.pullSlide = null;
    slot.flight = null;
    slot.placed = false;
    if (activeSlot === slot) activeSlot = null;
  }

  function startReturnFlight(
    slot: OrbitSlot,
    placement: PanelPlacement | null,
    artKit: ToolPanelArtKit | null,
    origin: THREE.Vector3,
  ): void {
    const panel = artKit ? artKit.byKind(slot.kind) : null;
    if (!placement || !panel) {
      resetSlot(slot);
      return;
    }
    const orbit0 = orbitAngle;
    const landAngle = wrapAngle(orbit0 + slot.slotOffset);
    const fromPos = panel.group.position;
    const startAngle = Math.atan2(fromPos.x - origin.x, fromPos.z - origin.z);
    const delta0 = wrapAngle(landAngle - startAngle);
    const durationS = RETURN_FLIGHT_BASE_S + RETURN_FLIGHT_ARC_S * (Math.abs(delta0) / Math.PI);
    slot.mode = "flight";
    slot.pullSlide = null;
    slot.flight = {
      startAngle,
      delta0,
      orbit0,
      from: fromPos.clone(),
      fromQuat: panel.group.quaternion.clone(),
      fromWidth: panel.width,
      elapsedS: 0,
      durationS,
    };
  }

  return {
    activeKind: () => activeSlot?.kind ?? null,

    beginPull(kind, placement, artKit, origin, cameraPosition) {
      const slot = byKind.get(kind);
      if (!slot) return;
      slot.flight = null;
      activeSlot = slot;
      sideWorld.copy(placement.sideCatch).add(origin);

      const panel = artKit ? artKit.byKind(kind) : null;
      const startPos = new THREE.Vector3();
      const fromQuat = new THREE.Quaternion();
      let fromWidth = placement.orbitPanelW;

      if (slot.mode === "orbit" || !slot.placed || !panel) {
        ringPoint(
          placement.orbitRadius,
          placement.restHipsY,
          orbitAngle + slot.slotOffset,
          origin,
          startPos,
        );
        outwardQuat(startPos, origin, cameraPosition, fromQuat);
      } else {
        startPos.copy(panel.group.position);
        fromQuat.copy(panel.group.quaternion);
        fromWidth = panel.width;
      }

      const startAngle = Math.atan2(startPos.x - origin.x, startPos.z - origin.z);
      const sideAngle = Math.atan2(sideWorld.x - origin.x, sideWorld.z - origin.z);
      const startRingPos = ringPoint(
        placement.orbitRadius,
        placement.restHipsY,
        startAngle,
        origin,
        new THREE.Vector3(),
      );
      slot.pullSlide = {
        startAngle,
        deltaAngle: wrapAngle(sideAngle - startAngle),
        startLift: startPos.clone().sub(startRingPos),
        fromQuat,
        fromWidth,
      };
      slot.mode = "pull-approach";
    },

    lockActiveFront() {
      if (!activeSlot) return;
      activeSlot.mode = "front";
      activeSlot.pullSlide = null;
    },

    beginPush() {
      if (activeSlot) activeSlot.mode = "front";
    },

    freezeForExit() {
      activeSlot = null;
      for (const slot of slots) {
        slot.mode = "frozen";
        slot.pullSlide = null;
        slot.flight = null;
      }
    },

    returnKind(kind, placement, artKit, origin) {
      const slot = byKind.get(kind);
      if (!slot) return;
      if (activeSlot === slot) activeSlot = null;
      if (slot.mode !== "orbit") startReturnFlight(slot, placement, artKit, origin);
    },

    resetKind(kind) {
      const slot = byKind.get(kind);
      if (slot) resetSlot(slot);
    },

    resetAllToOrbit() {
      for (const slot of slots) resetSlot(slot);
    },

    reset(hand) {
      orbitAngle = restOrbitAngle(hand);
      for (const slot of slots) {
        slot.slotOffset = slotOffset(slot.kind, hand);
        resetSlot(slot);
      }
    },

    step(opts) {
      const {
        dt,
        spinOrbit,
        standingAngle,
        activeClip,
        clipFrame,
        placement,
        artKit,
        origin,
        cameraPosition,
      } = opts;
      if (standingAngle !== null) orbitAngle = standingAngle;
      else if (spinOrbit) orbitAngle += RING_ANGULAR_SPEED * dt;

      frontWorld.copy(placement.frontSpot).add(origin);
      sideWorld.copy(placement.sideCatch).add(origin);

      if (activeSlot && activeClip === "tool_pull") {
        if (activeSlot.mode === "pull-approach" && clipFrame >= PULL_SIDE_FRAME) {
          activeSlot.mode = "pull-drag";
        }
        if (activeSlot.mode === "pull-drag" && clipFrame >= PULL_FRONT_FRAME) {
          activeSlot.mode = "front";
        }
      } else if (activeSlot && activeClip === "tool_push") {
        if (activeSlot.mode === "front" && clipFrame >= PUSH_DRAG_START_FRAME) {
          activeSlot.mode = "push-drag";
        }
        if (activeSlot.mode === "push-drag" && clipFrame >= PUSH_RELEASE_FRAME) {
          const returning = activeSlot;
          activeSlot = null;
          startReturnFlight(returning, placement, artKit, origin);
        }
      }

      for (const slot of slots) {
        if (slot.mode === "frozen") continue;
        const panel = artKit.byKind(slot.kind);
        const group = panel.group;
        const scaleFactor = opts.scaleFactorFor(slot.kind);

        if (slot.mode === "flight" && slot.flight) {
          const flight = slot.flight;
          flight.elapsedS += dt;
          const progress = clamp01(flight.elapsedS / flight.durationS);
          const eased = easeOut(progress);
          const delta = flight.delta0 + (orbitAngle - flight.orbit0);
          ringPoint(
            placement.orbitRadius,
            placement.restHipsY,
            flight.startAngle,
            origin,
            scratchPos,
          );
          flightLift.copy(flight.from).sub(scratchPos);
          ringPoint(
            placement.orbitRadius,
            placement.restHipsY,
            flight.startAngle + delta * eased,
            origin,
            group.position,
          ).addScaledVector(flightLift, 1 - eased);
          outwardQuat(group.position, origin, cameraPosition, scratchQuat);
          group.quaternion.copy(flight.fromQuat).slerp(scratchQuat, eased);
          artKit.setPanelWidth(
            slot.kind,
            THREE.MathUtils.lerp(flight.fromWidth, placement.orbitPanelW, eased),
            scaleFactor,
          );
          if (progress >= 1) resetSlot(slot);
        } else if (slot.mode === "pull-approach" && slot.pullSlide) {
          const slide = slot.pullSlide;
          const eased = easeInOut(clamp01(clipFrame / PULL_SIDE_FRAME));
          const angle = slide.startAngle + slide.deltaAngle * eased;
          const sideAngle = slide.startAngle + slide.deltaAngle;
          ringPoint(placement.orbitRadius, placement.restHipsY, sideAngle, origin, sideRingPos);
          sideLift.copy(sideWorld).sub(sideRingPos);
          ringPoint(placement.orbitRadius, placement.restHipsY, angle, origin, group.position)
            .addScaledVector(slide.startLift, 1 - eased)
            .addScaledVector(sideLift, eased);
          group.quaternion.copy(slide.fromQuat).slerp(placement.sidePanelQuat, eased);
          artKit.setPanelWidth(
            slot.kind,
            THREE.MathUtils.lerp(slide.fromWidth, placement.orbitPanelW, eased),
            scaleFactor,
          );
        } else if (slot.mode === "pull-drag") {
          const eased = easeInOut(
            clamp01((clipFrame - PULL_SIDE_FRAME) / (PULL_FRONT_FRAME - PULL_SIDE_FRAME)),
          );
          group.position.lerpVectors(sideWorld, frontWorld, eased);
          group.quaternion.copy(placement.sidePanelQuat).slerp(placement.frontPanelQuat, eased);
          artKit.setPanelWidth(
            slot.kind,
            THREE.MathUtils.lerp(placement.orbitPanelW, placement.activePanelW, eased),
            scaleFactor,
          );
        } else if (slot.mode === "front") {
          group.position.copy(frontWorld);
          group.quaternion.copy(placement.frontPanelQuat);
          artKit.setPanelWidth(slot.kind, placement.activePanelW, scaleFactor);
        } else if (slot.mode === "push-drag") {
          const eased = easeInOut(
            clamp01(
              (clipFrame - PUSH_DRAG_START_FRAME) / (PUSH_RELEASE_FRAME - PUSH_DRAG_START_FRAME),
            ),
          );
          group.position.lerpVectors(frontWorld, sideWorld, eased);
          group.quaternion.copy(placement.frontPanelQuat).slerp(placement.sidePanelQuat, eased);
          artKit.setPanelWidth(
            slot.kind,
            THREE.MathUtils.lerp(placement.activePanelW, placement.orbitPanelW, eased),
            scaleFactor,
          );
        } else {
          ringPoint(
            placement.orbitRadius,
            placement.restHipsY,
            orbitAngle + slot.slotOffset,
            origin,
            group.position,
          );
          outwardQuat(group.position, origin, cameraPosition, group.quaternion);
          const width = artKit.isMarked(slot.kind)
            ? placement.orbitPanelW * MARKED_WIDTH_SCALE
            : placement.orbitPanelW;
          artKit.setPanelWidth(slot.kind, width, scaleFactor);
        }

        slot.placed = true;
        group.updateMatrixWorld(true);
      }
    },

    isMoving() {
      for (const slot of slots) {
        if (
          slot.mode === "pull-approach" ||
          slot.mode === "pull-drag" ||
          slot.mode === "push-drag" ||
          slot.mode === "flight"
        ) {
          return true;
        }
      }
      return false;
    },
  };
}
