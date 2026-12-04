/** stroll.test.ts — the XR stroll moves her between dwell, walk, sit and attend over the detected space. */

import { expect, it } from "vitest";
import type { Space } from "./space";
import { type StrollInput, type StrollState, stepXrStroll } from "./stroll";

const SEAT = { x: 0, z: 1, y: 0.45, area: 0.25 };

const SPACE: Space = {
  floorY: 0,
  floor: [
    { x: -5, z: -5 },
    { x: 5, z: -5 },
    { x: 5, z: 5 },
    { x: -5, z: 5 },
  ],
  bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 },
  seats: [SEAT],
};

const IDLE: StrollInput = { space: SPACE, user: null, approach: false, held: false };

const rng = () => 0.5;

it("walks to a walkable point when a dwell ends and the roll stays off the seats", () => {
  const state: StrollState = {
    pose: { x: 0, z: 0, yaw: 0 },
    phase: { kind: "dwell", leftMs: 500 },
  };

  expect(stepXrStroll(state, 1000, IDLE, () => 0.9)).toEqual({
    pose: { x: 0, z: 0, yaw: 0 },
    phase: { kind: "walk", to: { x: 4, z: 4 }, target: "point", seat: null },
  });
});

it("walks 1 m at 0.5 m/s and arrives after 2000 ms of steps", () => {
  const start: StrollState = {
    pose: { x: 0, z: 0, yaw: 0 },
    phase: { kind: "walk", to: { x: 0, z: 1 }, target: "point", seat: null },
  };
  const mid = stepXrStroll(start, 1000, IDLE, rng);
  const end = stepXrStroll(mid, 1000, IDLE, rng);

  expect([mid, end]).toEqual([
    {
      pose: { x: 0, z: 0.5, yaw: 0 },
      phase: { kind: "walk", to: { x: 0, z: 1 }, target: "point", seat: null },
    },
    {
      pose: { x: 0, z: 1, yaw: 0 },
      phase: { kind: "dwell", leftMs: 7000 },
    },
  ]);
});

it("sits when a walk to a seat arrives", () => {
  const state: StrollState = {
    pose: { x: 0, z: 0, yaw: 0 },
    phase: { kind: "walk", to: { x: 0, z: 1 }, target: "seat", seat: SEAT },
  };

  expect(stepXrStroll(state, 2000, IDLE, rng)).toEqual({
    pose: { x: 0, z: 1, yaw: 0 },
    phase: { kind: "sit", seat: SEAT, leftMs: 30000 },
  });
});

it("retargets a walk to 0.8 m from the user toward her when an approach arrives", () => {
  const state: StrollState = {
    pose: { x: 1, z: 0, yaw: 0 },
    phase: { kind: "walk", to: { x: 5, z: 0 }, target: "point", seat: null },
  };

  expect(
    stepXrStroll(
      state,
      100,
      { space: SPACE, user: { x: 0, z: 0 }, approach: true, held: false },
      rng,
    ),
  ).toEqual({
    pose: { x: 1, z: 0, yaw: 0 },
    phase: { kind: "walk", to: { x: 0.8, z: 0 }, target: "user", seat: null },
  });
});

it("attends facing the user when the point 0.8 m from her is not walkable", () => {
  const state: StrollState = {
    pose: { x: 4.95, z: 0, yaw: 0 },
    phase: { kind: "dwell", leftMs: 3000 },
  };

  expect(
    stepXrStroll(
      state,
      100,
      { space: SPACE, user: { x: 4.6, z: 0 }, approach: true, held: false },
      rng,
    ),
  ).toEqual({
    pose: { x: 4.95, z: 0, yaw: -Math.PI / 2 },
    phase: { kind: "attend", leftMs: 20000 },
  });
});

it("holds the attend countdown while a fed motion is still playing", () => {
  const state: StrollState = {
    pose: { x: 0, z: 0, yaw: Math.PI },
    phase: { kind: "attend", leftMs: 20000 },
  };
  const held = stepXrStroll(state, 1000, { ...IDLE, held: true }, rng);
  const released = stepXrStroll(held, 1000, IDLE, rng);

  expect([held, released]).toEqual([
    { pose: { x: 0, z: 0, yaw: Math.PI }, phase: { kind: "attend", leftMs: 20000 } },
    { pose: { x: 0, z: 0, yaw: Math.PI }, phase: { kind: "attend", leftMs: 19000 } },
  ]);
});
