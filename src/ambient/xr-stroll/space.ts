/** The XR stroll's reading of the scanned room: floor height, walkable outline and the seats on it. */

export interface PlaneInput {
  orientation: "horizontal" | "vertical";
  /** XRPlane.semanticLabel, lower case, or null. */
  label: string | null;
  /** World height of a horizontal plane. */
  y: number;
  /** World x/z outline. */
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

/** Below this a low plane is more likely a rug or a step than the floor. */
const FLOOR_MIN_AREA_M2 = 1;
/** Keeps her body clear of the walls. */
const FLOOR_EDGE_MARGIN_M = 0.3;
/** Chair seats sit near 0.45 m and beds 0.45–0.6 m high. */
const SEAT_MIN_HEIGHT_M = 0.35;
const SEAT_MAX_HEIGHT_M = 0.65;
/** Below this a plane is a shelf or a stool, too small to sit on. */
const SEAT_MIN_AREA_M2 = 0.12;
/** A labelled seat runs from a low couch to a high bed, whatever its area. */
const LABELED_SEAT_MIN_HEIGHT_M = 0.25;
const LABELED_SEAT_MAX_HEIGHT_M = 0.8;

/** Surfaces the scan labels as somewhere she can sit. */
const SEAT_LABELS = new Set(["bed", "couch", "chair", "seat"]);

const isHorizontal = (plane: PlaneInput): boolean => plane.orientation === "horizontal";

function polygonArea(polygon: readonly { x: number; z: number }[]): number {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    twice += a.x * b.z - b.x * a.z;
  }
  return Math.abs(twice) / 2;
}

function polygonCentroid(polygon: readonly { x: number; z: number }[]): { x: number; z: number } {
  let twice = 0;
  let x = 0;
  let z = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const cross = a.x * b.z - b.x * a.z;
    twice += cross;
    x += (a.x + b.x) * cross;
    z += (a.z + b.z) * cross;
  }
  if (twice === 0) return polygon[0] ? { x: polygon[0].x, z: polygon[0].z } : { x: 0, z: 0 };
  return { x: x / (3 * twice), z: z / (3 * twice) };
}

function inside(polygon: readonly { x: number; z: number }[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) {
      within = !within;
    }
  }
  return within;
}

function edgeDistance(
  a: { x: number; z: number },
  b: { x: number; z: number },
  x: number,
  z: number,
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const along =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lengthSq));
  return Math.hypot(x - (a.x + along * dx), z - (a.z + along * dz));
}

/** True when (x, z) lies inside the floor outline and at least 0.3 m from every edge of it. */
export function isWalkable(space: Space, x: number, z: number): boolean {
  if (!inside(space.floor, x, z)) return false;
  for (let i = 0; i < space.floor.length; i++) {
    const a = space.floor[i];
    const b = space.floor[(i + 1) % space.floor.length];
    if (edgeDistance(a, b, x, z) < FLOOR_EDGE_MARGIN_M) return false;
  }
  return true;
}

function lowest(planes: readonly PlaneInput[]): PlaneInput | undefined {
  let low: PlaneInput | undefined;
  for (const plane of planes) if (!low || plane.y < low.y) low = plane;
  return low;
}

function seatOf(plane: PlaneInput, floorY: number): Seat | null {
  const height = plane.y - floorY;
  const area = polygonArea(plane.polygon);
  const counts =
    plane.label === null
      ? height >= SEAT_MIN_HEIGHT_M && height <= SEAT_MAX_HEIGHT_M && area >= SEAT_MIN_AREA_M2
      : SEAT_LABELS.has(plane.label) &&
        height >= LABELED_SEAT_MIN_HEIGHT_M &&
        height <= LABELED_SEAT_MAX_HEIGHT_M;
  if (!counts) return null;
  const centroid = polygonCentroid(plane.polygon);
  return { x: centroid.x, z: centroid.z, y: plane.y, area };
}

/** The space a scan describes, or null when no horizontal plane can hold her. */
export function classifySpace(planes: readonly PlaneInput[]): Space | null {
  const horizontal = planes.filter(isHorizontal);
  const floorPlane =
    lowest(horizontal.filter((plane) => plane.label === "floor")) ??
    lowest(horizontal.filter((plane) => polygonArea(plane.polygon) >= FLOOR_MIN_AREA_M2));
  if (!floorPlane) return null;

  const xs = floorPlane.polygon.map((point) => point.x);
  const zs = floorPlane.polygon.map((point) => point.z);
  const bounds = {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
  const floor: Space = { floorY: floorPlane.y, floor: floorPlane.polygon, bounds, seats: [] };
  const centroid = polygonCentroid(floorPlane.polygon);
  const middle = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  if (!isWalkable(floor, centroid.x, centroid.z) && !isWalkable(floor, middle.x, middle.z)) {
    return null;
  }

  const seats = horizontal
    .filter((plane) => plane !== floorPlane)
    .map((plane) => seatOf(plane, floorPlane.y))
    .filter((seat): seat is Seat => seat !== null);
  return { ...floor, seats };
}
