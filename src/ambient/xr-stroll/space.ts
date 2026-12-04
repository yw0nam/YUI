/** The XR stroll's reading of the scanned room: floor height, walkable outline and the seats on it. */

export interface PlaneInput {
  orientation: "horizontal" | "vertical";
  label: string | null;
  y: number;
  polygon: readonly { x: number; z: number }[];
}

export interface FloorBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Seat {
  x: number;
  z: number;
  y: number;
  area: number;
}

export interface Space {
  floorY: number;
  floor: readonly { x: number; z: number }[];
  bounds: FloorBounds;
  seats: readonly Seat[];
}

/** True when (x, z) lies inside the floor outline and at least 0.3 m from every edge of it. */
export function isWalkable(_space: Space, _x: number, _z: number): boolean {
  return false;
}

export function classifySpace(_planes: readonly PlaneInput[]): Space | null {
  return { floorY: 0, floor: [], bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, seats: [] };
}
