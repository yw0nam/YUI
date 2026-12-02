/** The cloud frame's outline: a rounded rectangle walked in arcs that puff outward. */

/** Room the outline's puffs and shadow need outside the box they wrap. */
export const CLOUD_MARGIN = 24;

export interface CloudPathOptions {
  /** Left edge of the outline. */
  x?: number;
  /** Top edge of the outline. */
  y?: number;
  /** Distance the walker covers between puffs. */
  spacing?: number;
  /** Puff radius as a multiple of half its spacing. */
  lift?: number;
  /** Corner radius of the rounded rectangle the puffs ride. */
  corner?: number;
  /** Random spread of the puff spacing, from 0 to 1. */
  jitter?: number;
  /** Seed of the spacing: one seed draws one outline. */
  seed?: number;
}

const DEFAULTS = { spacing: 34, lift: 1.08, corner: 46, jitter: 0.3, seed: 7 } as const;

/** The mock's arc-radius spread around half the chord (±12%). */
const RADIUS_JITTER = 0.12;

/** A second jitter channel, so radius draws do not echo the spacing draws. */
const RADIUS_CHANNEL = 0x5bd1e995;

type Point = readonly [number, number];

const round = (n: number): number => Math.round(n * 10) / 10;

/** One jitter draw per puff index: the same index draws the same jitter at any size, so a
    growing outline keeps the puffs it already has instead of reshuffling them. */
function jitterFor(seed: number, index: number, spread: number): number {
  let state = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return ((state / 4294967296) * 2 - 1) * spread;
}

/** A rounded rectangle as a dense clockwise polyline, starting on its top edge. */
function roundedOutline(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): Point[] {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const points: Point[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
    for (let i = 0; i < n; i++) points.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  };
  const arc = (cx: number, cy: number, from: number): void => {
    const n = Math.max(2, Math.ceil((r * Math.PI) / 4));
    for (let i = 0; i < n; i++) {
      const a = from + ((Math.PI / 2) * i) / n;
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  line(x + r, y, x + width - r, y);
  arc(x + width - r, y + r, -Math.PI / 2);
  line(x + width, y + r, x + width, y + height - r);
  arc(x + width - r, y + height - r, 0);
  line(x + width - r, y + height, x + r, y + height);
  arc(x + r, y + height - r, Math.PI / 2);
  line(x, y + height - r, x, y + r);
  arc(x + r, y + r, Math.PI);
  return points;
}

/** Points along a closed polyline, by distance from its first point. */
function walker(points: Point[]): { length: number; at(distance: number): Point } {
  const cumulative = [0];
  for (let i = 1; i <= points.length; i++) {
    const a = points[i % points.length]!;
    const b = points[i - 1]!;
    cumulative.push(cumulative[i - 1]! + Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  const length = cumulative[cumulative.length - 1]!;
  const at = (distance: number): Point => {
    const s = ((distance % length) + length) % length;
    let i = 1;
    while (cumulative[i]! < s) i++;
    // A zero-length segment would divide by zero; step over it whole.
    const t = (s - cumulative[i - 1]!) / (cumulative[i]! - cumulative[i - 1]! || 1);
    const a = points[i - 1]!;
    const b = points[i % points.length]!;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  return { length, at };
}

/** An SVG path of outward arcs around a rounded rectangle's inset. */
export function cloudPath(width: number, height: number, options: CloudPathOptions = {}): string {
  const {
    x = 0,
    y = 0,
    spacing = DEFAULTS.spacing,
    lift = DEFAULTS.lift,
    corner = DEFAULTS.corner,
    jitter = DEFAULTS.jitter,
    seed = DEFAULTS.seed,
  } = options;
  const half = spacing / 2;
  const radius = half * lift;
  const inset = Math.min(
    radius - Math.sqrt(radius * radius - half * half),
    width / 2 - 1,
    height / 2 - 1,
  );
  if (!(inset > 0)) return "";
  const { length, at } = walker(
    roundedOutline(x + inset, y + inset, width - 2 * inset, height - 2 * inset, corner),
  );

  // Chords depend on their puff index alone, so a grown rectangle keeps the puffs it had;
  // the walk closes on the start point with whatever gap is left over.
  const chords: number[] = [];
  let total = 0;
  while (total < length - spacing * 0.5) {
    const chord = spacing * (1 + jitterFor(seed, chords.length, jitter));
    chords.push(chord);
    total += chord;
  }
  if (chords.length === 0) return "";
  let walked = 0;
  const points = chords.map((chord) => {
    const point = at(walked);
    walked += chord;
    return point;
  });

  let d = `M${round(points[0]![0])} ${round(points[0]![1])}`;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const r = Math.max(
      chord / 2 + 0.01,
      (chord / 2) * lift * (1 + jitterFor(seed ^ RADIUS_CHANNEL, i, RADIUS_JITTER)),
    );
    d += `A${round(r)} ${round(r)} 0 0 1 ${round(b[0])} ${round(b[1])}`;
  });
  return `${d}Z`;
}
