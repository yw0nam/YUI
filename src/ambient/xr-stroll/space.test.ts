/** space.test.ts — the XR stroll's reading of the scanned room: the floor, its walkable area and the seats on it. */

import { expect, it } from "vitest";
import { classifySpace, isWalkable, type PlaneInput, type Space } from "./space";

const FLOOR: PlaneInput = {
  orientation: "horizontal",
  label: "floor",
  y: 0,
  polygon: [
    { x: -2, z: -2 },
    { x: 2, z: -2 },
    { x: 2, z: 2 },
    { x: -2, z: 2 },
  ],
};

const SEAT_BY_SIZE: PlaneInput = {
  orientation: "horizontal",
  label: null,
  y: 0.45,
  polygon: [
    { x: 0.75, z: 0.75 },
    { x: 1.25, z: 0.75 },
    { x: 1.25, z: 1.25 },
    { x: 0.75, z: 1.25 },
  ],
};

const DESK: PlaneInput = {
  orientation: "horizontal",
  label: "desk",
  y: 0.75,
  polygon: [
    { x: -1.6, z: 0.6 },
    { x: -0.4, z: 0.6 },
    { x: -0.4, z: 1.2 },
    { x: -1.6, z: 1.2 },
  ],
};

const BED: PlaneInput = {
  orientation: "horizontal",
  label: "bed",
  y: 0.5,
  polygon: [
    { x: -1.5, z: -1.5 },
    { x: 0.5, z: -1.5 },
    { x: 0.5, z: 0.5 },
    { x: -1.5, z: 0.5 },
  ],
};

const RUG: PlaneInput = {
  orientation: "horizontal",
  label: null,
  y: 0.02,
  polygon: [
    { x: 1, z: -2 },
    { x: 2, z: -2 },
    { x: 2, z: -1.5 },
    { x: 1, z: -1.5 },
  ],
};

const OTHER: PlaneInput = {
  orientation: "horizontal",
  label: "other",
  y: 0.5,
  polygon: [
    { x: 0.5, z: -0.5 },
    { x: 1.5, z: -0.5 },
    { x: 1.5, z: 0.5 },
    { x: 0.5, z: 0.5 },
  ],
};

const WALL: PlaneInput = {
  orientation: "vertical",
  label: "wall",
  y: 1.4,
  polygon: [
    { x: -2, z: -2 },
    { x: 2, z: -2 },
    { x: 2, z: -2.2 },
    { x: -2, z: -2.2 },
  ],
};

const SMALL_FLOOR: PlaneInput = {
  orientation: "horizontal",
  label: "floor",
  y: 0,
  polygon: [
    { x: 0, z: 0 },
    { x: 0.4, z: 0 },
    { x: 0.4, z: 0.4 },
    { x: 0, z: 0.4 },
  ],
};

const UNLABELLED_FLOOR: PlaneInput = {
  orientation: "horizontal",
  label: null,
  y: 0,
  polygon: [
    { x: -2, z: -2 },
    { x: 2, z: -2 },
    { x: 2, z: 2 },
    { x: -2, z: 2 },
  ],
};

const LOWER_RUG: PlaneInput = {
  orientation: "horizontal",
  label: null,
  y: -0.01,
  polygon: [
    { x: -1, z: -1 },
    { x: 0, z: -1 },
    { x: 0, z: -0.5 },
    { x: -1, z: -0.5 },
  ],
};

it("reads the labelled floor, the seat-sized plane on it and the bed, and ignores the desk, rug and 'other'", () => {
  expect(classifySpace([FLOOR, SEAT_BY_SIZE, DESK, BED, RUG, OTHER])).toEqual({
    floorY: 0,
    floor: FLOOR.polygon,
    bounds: { minX: -2, maxX: 2, minZ: -2, maxZ: 2 },
    seats: [
      { x: 1, z: 1, y: 0.45, area: 0.25 },
      { x: -0.5, z: -0.5, y: 0.5, area: 4 },
    ],
  });
});

it.each([
  ["no horizontal plane", [WALL]],
  ["a floor with no point 0.3 m from every edge", [SMALL_FLOOR]],
] as const)("leaves no space for %s", (_, planes) => {
  expect(classifySpace(planes)).toBeNull();
});

it("takes the lowest unlabelled plane of at least 1 m² as the floor, not a rug below it", () => {
  expect(classifySpace([LOWER_RUG, UNLABELLED_FLOOR])).toEqual({
    floorY: 0,
    floor: UNLABELLED_FLOOR.polygon,
    bounds: { minX: -2, maxX: 2, minZ: -2, maxZ: 2 },
    seats: [],
  });
});

const L_FLOOR: Space = {
  floorY: 0,
  floor: [
    { x: 0, z: 0 },
    { x: 6, z: 0 },
    { x: 6, z: 3 },
    { x: 3, z: 3 },
    { x: 3, z: 6 },
    { x: 0, z: 6 },
  ],
  bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 6 },
  seats: [],
};

it("rejects the notch and the edge margin of an L-shaped floor and accepts a point in each arm", () => {
  expect([
    isWalkable(L_FLOOR, 5, 5),
    isWalkable(L_FLOOR, 0.2, 1.5),
    isWalkable(L_FLOOR, 1.5, 1.5),
    isWalkable(L_FLOOR, 1.5, 4.5),
  ]).toEqual([false, false, true, true]);
});
