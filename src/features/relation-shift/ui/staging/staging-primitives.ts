/** The staging's primitives: nodes in the two layers, beats at absolute times, and the shapes the stagings draw. */

export interface Point {
  x: number;
  y: number;
}

/** One staging run: where it draws, where she is, and the clock its beats sit on. */
export interface StagingRun {
  name: string;
  front: HTMLElement;
  behind: HTMLElement;
  width: number;
  height: number;
  /** The top of her head and her chest, in the window's CSS px. */
  head: Point;
  chest: Point;
  /** Her canvas, whose rim glow some stagings animate; null under reduced motion. */
  rim: HTMLElement | null;
  /** What the shatter shakes: her stage and the front layer. Empty under reduced motion. */
  shake: readonly HTMLElement[];
  reduced: boolean;
  /** Unique per run, for SVG ids. */
  id: string;
  random: () => number;
  /** Delay and speed applied to every beat, so a staging can run as a quick prefix of another. */
  delayMs: number;
  speed: number;
  anims: Animation[];
}

export type Props = Record<string, string | number>;
export type Beat = [number, Props, string?];

export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
/** Fills and loops that reverse. */
export const EASE_IN_OUT = "cubic-bezier(0.45, 0, 0.55, 1)";
/** Gravity only: a falling piece speeds up. */
export const FALL = "cubic-bezier(0.32, 0, 0.67, 0)";

/** A small seeded random source, so a staging draws the same pieces every time. */
export function seeded(seed: string): () => number {
  let s = [...seed].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 17) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function node(
  run: StagingRun,
  layer: HTMLElement,
  cx: number,
  cy: number,
  w: number,
  h: number,
  html: string,
  cls = "",
): HTMLDivElement {
  const n = document.createElement("div");
  n.className = `yui-relation-shift__node ${cls}`.trim();
  n.dataset.staging = run.name;
  n.style.cssText = `left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px`;
  n.innerHTML = html;
  layer.append(n);
  return n;
}

/** A node filling its parent, turning about `origin`. */
export function sub(
  run: StagingRun,
  parent: HTMLElement,
  html: string,
  origin?: string,
): HTMLDivElement {
  const n = document.createElement("div");
  n.className = "yui-relation-shift__node";
  n.dataset.staging = run.name;
  n.style.inset = "0";
  if (origin) n.style.transformOrigin = origin;
  n.innerHTML = html;
  parent.append(n);
  return n;
}

/** One animation whose keyframes sit at absolute times (ms from the staging's start). */
export function beat(run: StagingRun, el: Element | null, keys: Beat[], ease = EASE_OUT): void {
  if (!el) return;
  const t0 = keys[0]![0];
  const t1 = keys[keys.length - 1]![0];
  const frames = keys.map(([t, p, e]) => ({
    ...p,
    offset: (t - t0) / (t1 - t0),
    easing: e ?? ease,
  }));
  run.anims.push(
    el.animate(frames, {
      duration: (t1 - t0) * run.speed,
      delay: run.delayMs + t0 * run.speed,
      fill: "both",
    }),
  );
}

/** A repeating helper motion (a wave, a rumble) on the staging's clock. */
export function loop(
  run: StagingRun,
  el: Element | null,
  frames: Keyframe[],
  o: { duration: number; delay: number; iterations: number; direction?: PlaybackDirection },
): void {
  if (!el) return;
  run.anims.push(
    el.animate(frames, {
      ...o,
      duration: o.duration * run.speed,
      delay: run.delayMs + o.delay * run.speed,
      fill: "both",
    }),
  );
}

/** A piece's pose at time `atMs`: its opacity and one transform (translate, rotate, scale), as one keyframe. */
export const pose = (
  atMs: number,
  opacity: number,
  x = 0,
  y = 0,
  scale = 1,
  rotateDeg = 0,
  easing?: string,
): Beat => [
  atMs,
  { opacity, transform: `translate(${x}px, ${y}px) rotate(${rotateDeg}deg) scale(${scale})` },
  easing,
];

/** A staging colour: each names a `--yui-shift-*` token that `staging.css` paints through `data-fill`, `data-stroke` and `data-stop`; `data-line` sets a line's width. */
export type Tone =
  | "rose"
  | "rose-hi"
  | "rose-deep"
  | "rose-faded"
  | "peach"
  | "gold"
  | "cream"
  | "light"
  | "sun"
  | "petal"
  | "petal-pale"
  | "ash"
  | "ash-hi"
  | "ash-lo"
  | "ash-warm-hi"
  | "ash-warm-lo"
  | "ink"
  | "drop"
  | "cloud-hi"
  | "cloud-lo"
  | "blue"
  | "chill-hi"
  | "chill-lo"
  | "chill-rain"
  | "storm"
  | "storm-hi"
  | "storm-rain"
  | "faded-hi"
  | "faded-mid"
  | "faded-lo";

/** A token's value read from the page, for the few colours a keyframe needs. */
export const toneValue = (el: Element, tone: Tone): string =>
  getComputedStyle(el).getPropertyValue(`--yui-shift-${tone}`).trim();

export const svg = (inner: string, w = 48, h = w): string =>
  `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${inner}</svg>`;

export const HEART =
  "M24 42.4C12.4 33.2 5 26.4 5 17.8 5 11.8 9.6 7.2 15.4 7.2c3.6 0 6.8 1.8 8.6 4.6 1.8-2.8 5-4.6 8.6-4.6 5.8 0 10.4 4.6 10.4 10.6 0 8.6-7.4 15.4-19 24.6z";
const SPARK =
  "M24 2C25.6 16 32 22.4 46 24 32 25.6 25.6 32 24 46 22.4 32 16 25.6 2 24 16 22.4 22.4 16 24 2Z";
const WAVE = "M-48 8q6-4.5 12 0t12 0 12 0 12 0 12 0 12 0 12 0 12 0V60H-48z";
export const GLOSS =
  '<path d="M10.5 15.2c.9-3.3 3.8-5.1 6.8-4.6" fill="none" data-stroke="cream" data-line="2.4" stroke-linecap="round" opacity=".85"/><circle cx="32" cy="12.6" r="1.4" data-fill="cream" opacity=".55"/>';
/** Broken-heart halves: the clip edges share one zigzag, which the crack line traces. */
export const ZIG = "21.5 11 27 19 20.5 27.5 25.5 35";
const HALF_L = `M0 0H24.5L${ZIG} 23 48H0z`;
const HALF_R = "M24.5 0H48V48H23L25.5 35 20.5 27.5 27 19 21.5 11z";

/** A vertical gradient through three tones. */
export const gradient = (id: string, tones: readonly [Tone, Tone, Tone], mid = 0.45): string =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" data-stop="${tones[0]}"/><stop offset="${mid}" data-stop="${tones[1]}"/><stop offset="1" data-stop="${tones[2]}"/></linearGradient>`;

const ROSE_TONES = ["rose-hi", "rose", "rose-deep"] as const;

export const glossHeart = (id: string, tones: readonly [Tone, Tone, Tone] = ROSE_TONES): string =>
  `<defs>${gradient(id, tones)}</defs><path d="${HEART}" fill="url(#${id})"/>${GLOSS}`;

/** A heart clipped to a wave whose level (`.lvl`) and swell (`.wav`) the staging moves. */
export const fillHeart = (id: string): string =>
  `<defs><clipPath id="${id}c"><path d="${HEART}"/></clipPath>${gradient(`${id}g`, ROSE_TONES, 0.5)}</defs><g clip-path="url(#${id}c)"><g class="lvl"><g class="wav"><path d="${WAVE}" fill="url(#${id}g)"/></g></g></g>`;

export const halfHeart = (id: string, side: "l" | "r", tones: readonly [Tone, Tone, Tone]) =>
  svg(
    `<defs><clipPath id="${id}${side}"><path d="${side === "l" ? HALF_L : HALF_R}"/></clipPath></defs><g clip-path="url(#${id}${side})">${glossHeart(`${id}${side}g`, tones)}</g>`,
  );

export const SHAPE = {
  heart: (t: Tone) => svg(`<path d="${HEART}" data-fill="${t}"/>`),
  spark: (t: Tone) => svg(`<path d="${SPARK}" data-fill="${t}"/>`),
  dot: (t: Tone) => svg(`<circle cx="24" cy="24" r="15" data-fill="${t}"/>`),
  shard: (t: Tone) => svg(`<path d="M8 6 42 18 16 42z" data-fill="${t}"/>`),
  drop: (t: Tone) =>
    svg(
      `<path d="M24 3C24 3 11 22 11 31a13 13 0 0 0 26 0C37 22 24 3 24 3z" data-fill="${t}" data-stroke="ink" stroke-opacity=".55" data-line="3"/>`,
    ),
  petal: (t: Tone) =>
    svg(
      `<path d="M24 45C11 35 6 21 13 7c4 3 7.5 4 11 1.8 3.5 2.2 7 1.2 11-1.8 7 14 2 28-11 38z" data-fill="${t}"/><path d="M24 40V17" data-stroke="cream" stroke-opacity=".55" data-line="1.6" stroke-linecap="round"/><path d="M16 14c-1.5 4-1.6 8-.4 12" fill="none" data-stroke="cream" stroke-opacity=".6" data-line="2" stroke-linecap="round"/>`,
    ),
};
export type ShapeKind = keyof typeof SHAPE;

export const WARM: readonly Tone[] = ["rose", "rose-hi", "peach", "gold"];

/** Mixed shapes thrown outward on uneven angles, distances, sizes and start times. */
export function burst(
  run: StagingRun,
  x: number,
  y: number,
  o: {
    n: number;
    r0: number;
    r1: number;
    t: number;
    dur: number;
    size: number;
    kinds: ShapeKind[];
    tones?: readonly Tone[];
  },
): void {
  const tones = o.tones ?? WARM;
  for (let i = 0; i < o.n; i++) {
    const kind = o.kinds[i % o.kinds.length]!;
    const a = (i / o.n) * Math.PI * 2 + (run.random() - 0.5) * 0.55;
    const d = o.r0 + run.random() * (o.r1 - o.r0);
    const s = Math.round(o.size * (0.6 + run.random() * 0.8));
    const p = node(
      run,
      run.front,
      x,
      y,
      s,
      s,
      SHAPE[kind](tones[Math.floor(run.random() * tones.length)]!),
    );
    const dx = Math.cos(a) * d;
    const dy = Math.sin(a) * d + (kind === "heart" ? -12 : kind === "dot" ? 8 : 0);
    const rot = kind === "heart" ? (run.random() - 0.5) * 50 : (run.random() - 0.5) * 220;
    const t0 = o.t + Math.round(run.random() * 70);
    const du = Math.round(o.dur * (0.75 + run.random() * 0.5));
    beat(run, p, [
      pose(t0, 0, 0, 0, 0.3),
      pose(t0 + du * 0.16, 1, dx * 0.55, dy * 0.5, 1, rot * 0.4),
      pose(t0 + du, 0, dx, dy, 0.2, rot),
    ]);
  }
}

export function twinkle(
  run: StagingRun,
  x: number,
  y: number,
  size: number,
  t: number,
  tone: Tone = "gold",
): void {
  beat(run, node(run, run.front, x, y, size, size, SHAPE.spark(tone)), [
    pose(t, 0, 0, 0, 0.2, 0),
    pose(t + 170, 1, 0, 0, 1, 45),
    pose(t + 470, 0, 0, 0, 0.3, 90),
  ]);
}

export function ring(
  run: StagingRun,
  x: number,
  y: number,
  size: number,
  tone: Tone,
  t: number,
  dur: number,
): void {
  const n = node(run, run.front, x, y, size, size, "", "is-ring");
  n.style.setProperty("--ring", `var(--yui-shift-${tone})`);
  beat(run, n, [pose(t, 0, 0, 0, 0.25), pose(t + 40, 0.9, 0, 0, 0.35), pose(t + dur, 0, 0, 0, 1)]);
}

/** Her rim glow: a drop-shadow on her canvas at strength `o` of a tone. */
export function rimGlow(run: StagingRun, keys: [number, number][], tone: Tone): void {
  if (!run.rim) return;
  const color = toneValue(run.rim, tone);
  const mix = (share: number) =>
    `color-mix(in oklch, ${color} ${Math.round(share * 100)}%, transparent)`;
  const filter = (o: number) =>
    `drop-shadow(0 0 6px ${mix(0.7 * o)}) drop-shadow(0 0 14px ${mix(0.45 * o)})`;
  beat(
    run,
    run.rim,
    keys.map(([t, o]) => [t, { filter: filter(o) }]),
    EASE_IN_OUT,
  );
}

/** A soft radial wash behind her. */
export function wash(
  run: StagingRun,
  x: number,
  y: number,
  w: number,
  h: number,
  tone: Tone,
  strength: number,
  keys: [number, number][],
): void {
  const n = node(run, run.behind, x, y, w, h, "", "is-wash");
  n.style.setProperty(
    "--wash",
    `color-mix(in oklch, var(--yui-shift-${tone}) ${Math.round(strength * 100)}%, transparent)`,
  );
  beat(
    run,
    n,
    keys.map(([t, o]) => [t, { opacity: o }]),
    EASE_IN_OUT,
  );
}

/** A light piece drifting down on a pendulum sway. */
export function drift(
  run: StagingRun,
  kind: ShapeKind,
  tone: Tone,
  x: number,
  y: number,
  o: { size: number; t: number; dur: number; dy: number; sway: number; rot: number },
): HTMLDivElement {
  const p = node(run, run.front, x, y, o.size, o.size, SHAPE[kind](tone));
  const keys: Beat[] = [
    pose(o.t, 0, 0, 0, 0.7, 0),
    pose(o.t + o.dur * 0.12, 1, o.sway * 0.4, o.dy * 0.06, 1, o.rot * 0.1, EASE_IN_OUT),
  ];
  for (let i = 1; i <= 4; i++) {
    const f = i / 4;
    keys.push(
      pose(
        o.t + o.dur * (0.12 + 0.88 * f),
        i === 4 ? 0 : i === 3 ? 0.75 : 1,
        (i % 2 ? -1 : 1) * o.sway,
        o.dy * f,
        i === 4 ? 0.85 : 1,
        o.rot * f,
        EASE_IN_OUT,
      ),
    );
  }
  beat(run, p, keys);
  return p;
}

/** Thin streaks dropped from a cloud's underside at a steady beat. */
export function rain(
  run: StagingRun,
  x: number,
  y: number,
  o: {
    n: number;
    t: number;
    gap: number;
    spread: number;
    dist: number;
    dur: number;
    tone: Tone;
    h: number;
    slant?: number;
  },
): void {
  const w = 3;
  const slant = o.slant ?? 0;
  for (let i = 0; i < o.n; i++) {
    const dx = -o.spread / 2 + ((i * 0.618) % 1) * o.spread + (run.random() - 0.5) * 6;
    const t0 = Math.round(o.t + i * o.gap + run.random() * o.gap * 0.6);
    const d = node(
      run,
      run.front,
      x + dx,
      y,
      w + 4,
      o.h,
      svg(
        `<path d="M${(w + 4) / 2 + slant * 0.25} 1.5 ${(w + 4) / 2 - slant * 0.25} ${o.h - 1.5}" data-stroke="${o.tone}" data-line="${w}" stroke-linecap="round" opacity=".9"/>`,
        w + 4,
        o.h,
      ),
    );
    const sx = -slant * (o.dist / o.h) * 0.25;
    const dd = o.dist * (0.85 + run.random() * 0.3);
    beat(run, d, [
      pose(t0, 0),
      pose(t0 + 50, 0.95, sx * 0.1, dd * 0.1, 1, 0, FALL),
      pose(t0 + o.dur, 0, sx, dd),
    ]);
  }
}

const PUFF = {
  l: [
    [30, 38, 17],
    [54, 26, 22],
    [64, 38, 15],
  ],
  r: [
    [64, 30, 14],
    [80, 30, 18],
    [96, 42, 13],
  ],
};
const SLAB = { l: [22, 36, 46, 20], r: [58, 36, 46, 20] };

/** A cloud of puffs lit from the upper left with a darker belly; `parts` draws the whole or one half. */
export function cloudSvg(id: string, hi: Tone, lo: Tone, parts: "lr" | "l" | "r" = "lr"): string {
  const sides = [...parts] as ("l" | "r")[];
  const puffs = sides.flatMap((p) => PUFF[p]);
  const slabs = sides.map((p) => SLAB[p]);
  const belly = parts === "lr" ? "M26 55h72" : parts === "l" ? "M26 55h38" : "M62 55h36";
  const shine = parts.includes("l")
    ? '<path d="M39 17c4-5 10-7 15-6" fill="none" data-stroke="cream" stroke-opacity=".38" data-line="2.2" stroke-linecap="round"/>'
    : "";
  return svg(
    `<defs><linearGradient id="${id}${parts}" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" data-stop="${hi}"/><stop offset="1" data-stop="${lo}"/></linearGradient></defs><g fill="url(#${id}${parts})">${puffs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}${slabs.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>`).join("")}</g><path d="${belly}" data-stroke="ink" stroke-opacity=".32" data-line="3" stroke-linecap="round"/>${shine}`,
    120,
    64,
  );
}
