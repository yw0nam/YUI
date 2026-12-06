/** The eight stagings, one per transition, placed around the top of her head and her chest. */
import type { Attitude } from "../../../../contract/types";
import {
  beat,
  burst,
  cloudSvg,
  drift,
  EASE_IN_OUT,
  FALL,
  fillHeart,
  GLOSS,
  glossHeart,
  HEART,
  halfHeart,
  loop,
  node,
  pose,
  rain,
  rimGlow,
  ring,
  SHAPE,
  type StagingRun,
  sub,
  svg,
  type Tone,
  twinkle,
  WARM,
  wash,
  ZIG,
} from "./staging-primitives";

export interface Staging {
  from: Attitude;
  to: Attitude;
  /** Its length (ms). */
  length: number;
  /** Its clearest frame (ms), held under reduced motion. */
  hero: number;
  play(run: StagingRun): void;
}

const brightness = (t: number, b: number): [number, { filter: string }] => [
  t,
  { filter: `brightness(${b})` },
];
const BUBBLE =
  '<path d="M14 2h24a12 12 0 0 1 12 12v10a12 12 0 0 1-12 12h-7l-5 9-5-9h-7A12 12 0 0 1 2 24V14A12 12 0 0 1 14 2z" data-fill="scrim" data-stroke="edge" data-line="1.5"/>';

/** hostile → cold: a cracked grey heart over her head half-heals with a faint light; small and slow. */
const thaw: Staging = {
  from: "hostile",
  to: "cold",
  length: 3400,
  hero: 2100,
  play(run) {
    const x = run.head.x;
    const y = run.head.y - 26;
    const id = run.id;
    const crack = `M22 9.5 ${ZIG} 24 41.5`;
    beat(
      run,
      node(run, run.front, x, y, 78, 78, "", "is-halo"),
      [
        pose(1300, 0, 0, 0, 0.7),
        pose(1850, 0.6, 0, 0, 1),
        pose(2500, 0.32, 0, -2, 1.05),
        pose(3300, 0, 0, -6, 1.1),
      ],
      EASE_IN_OUT,
    );
    const heart = node(
      run,
      run.front,
      x,
      y,
      40,
      40,
      svg(
        `<defs><linearGradient id="${id}a" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" data-stop="ash-hi"/><stop offset="1" data-stop="ash-lo"/></linearGradient><linearGradient id="${id}b" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" data-stop="ash-warm-hi"/><stop offset="1" data-stop="ash-warm-lo"/></linearGradient></defs><path d="${HEART}" fill="url(#${id}a)"/><path class="warm" d="${HEART}" fill="url(#${id}b)" opacity="0"/><path d="${HEART}" fill="none" data-stroke="ink" stroke-opacity=".45" data-line="1.6"/><path d="M10.5 15.2c.9-3.3 3.8-5.1 6.8-4.6" fill="none" data-stroke="cream" stroke-opacity=".7" data-line="2.4" stroke-linecap="round"/><path d="${crack}" fill="none" data-stroke="ink" data-line="2.2" stroke-linecap="round" stroke-linejoin="round"/><path class="sg" d="${crack}" pathLength="1" fill="none" data-stroke="light" stroke-opacity=".45" data-line="5.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 1" stroke-dashoffset="1"/><path class="sl" d="${crack}" pathLength="1" fill="none" data-stroke="light" data-line="2.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 1" stroke-dashoffset="1"/>`,
      ),
      "is-shadow",
    );
    beat(run, heart, [
      pose(0, 0, 0, -10, 0.9, -9),
      pose(700, 1, 0, 0, 1, -9),
      pose(760, 1, 0, 0, 1, -9),
      pose(800, 1, -1.2, 0, 1, -11),
      pose(850, 1, 1, 0, 1, -7),
      pose(900, 1, -0.6, 0, 1, -10),
      pose(960, 1, 0, 0, 1, -9),
      pose(1100, 1, 0, 0, 1, -9, EASE_IN_OUT),
      pose(2000, 1, 0, 0, 1, -3),
      pose(2600, 1, 0, 0, 1, -3),
      pose(3400, 0, 0, -8, 0.96, -2),
    ]);
    for (const cls of [".sg", ".sl"]) {
      beat(
        run,
        heart.querySelector(cls),
        [
          [1000, { strokeDashoffset: 1 }],
          [2000, { strokeDashoffset: 0.48 }],
        ],
        EASE_IN_OUT,
      );
    }
    beat(
      run,
      heart.querySelector(".warm"),
      [
        [1100, { opacity: 0 }],
        [2100, { opacity: 0.75 }],
      ],
      EASE_IN_OUT,
    );
    for (const [t, dx, dy] of [
      [1500, -1, 0],
      [1900, 3, 6],
    ] as const) {
      beat(
        run,
        node(run, run.front, x + dx, y + dy - 4, 4, 4, SHAPE.dot("light")),
        [pose(t, 0), pose(t + 250, 0.9, 1, -6), pose(t + 1100, 0, dx * 2, -30, 0.5)],
        EASE_IN_OUT,
      );
    }
  },
};

/** cold → neutral: a dark cloud over her parts and a sunbeam comes down on her. */
const clear: Staging = {
  from: "cold",
  to: "neutral",
  length: 3000,
  hero: 1150,
  play(run) {
    const x = run.head.x;
    const y = run.head.y - 30;
    const id = run.id;
    const shaft = node(run, run.behind, x, run.head.y + 14, 170, 220, "<i></i>", "is-shaft");
    shaft.style.transformOrigin = "50% 0";
    beat(run, shaft, [
      [700, { opacity: 0, transform: "scaleY(0.25)" }],
      [1150, { opacity: 0.9, transform: "scaleY(1)" }],
      [2200, { opacity: 0.7, transform: "scaleY(1)" }],
      [3000, { opacity: 0, transform: "scaleY(1.04)" }],
    ]);
    wash(run, x, run.head.y + 40, 190, 150, "sun", 0.6, [
      [900, 0],
      [1500, 1],
      [2300, 0.6],
      [3000, 0],
    ]);
    for (const [side, s] of [
      ["l", -1],
      ["r", 1],
    ] as const) {
      const sideCloud = node(
        run,
        run.front,
        x,
        y,
        120,
        64,
        cloudSvg(id, "cloud-hi", "cloud-lo", side),
        "is-shadow",
      );
      sideCloud.style.transformOrigin = `${s < 0 ? 30 : 70}% 70%`;
      beat(run, sideCloud, [
        pose(0, 0, 0, -3, 0.97),
        pose(350, 1, 0, 0, 1),
        pose(500, 1, 0, 0, 1, 0, EASE_IN_OUT),
        pose(600, 1, s * 1.5, 1, 1.03),
        pose(650, 1, 0, 0, 1),
        pose(1350, 0.6, s * 62, -4, 0.92, s * 5),
        pose(1750, 0, s * 84, -6, 0.86, s * 8),
      ]);
      beat(run, sideCloud.firstElementChild, [
        brightness(0, 1),
        brightness(650, 1),
        brightness(1400, 1.55),
      ]);
    }
    beat(run, node(run, run.front, x, y - 4, 46, 46, "", "is-halo"), [
      pose(730, 0, 0, 0, 0.5),
      pose(950, 0.9, 0, 0, 1),
      pose(1700, 0, 0, 0, 1.3),
    ]);
    beat(run, node(run, run.front, x, y - 4, 26, 26, SHAPE.spark("sun")), [
      pose(750, 0, 0, 0, 0.2, 0),
      pose(950, 1, 0, 0, 1.15, 30),
      pose(1150, 1, 0, 0, 0.9, 45),
      pose(1650, 0, 0, 0, 0.4, 90),
    ]);
    for (const [dx, t] of [
      [-22, 900],
      [2, 1020],
      [24, 1140],
    ] as const) {
      beat(run, node(run, run.front, x + dx, y + 30, 7, 10, SHAPE.drop("drop")), [
        pose(220, 0, 0, -4, 0.8),
        pose(420, 1, 0, 0, 1),
        pose(t, 1, 0, 0, 1),
        pose(t + 260, 0, 0, -8, 0.3),
      ]);
      beat(
        run,
        node(run, run.front, x + dx, y + 30, 5, 5, SHAPE.dot("light")),
        [
          pose(t + 60, 0, 0, 0, 0.5),
          pose(t + 260, 1, 0, -10, 1),
          pose(t + 1000, 0, dx * 0.3, -34, 0.5),
        ],
        EASE_IN_OUT,
      );
    }
  },
};

/** neutral → warm: a heart speech bubble pops over her head, hops twice, three sparkles. */
const pop: Staging = {
  from: "neutral",
  to: "warm",
  length: 2000,
  hero: 600,
  play(run) {
    const bx = run.head.x;
    const by = run.head.y - 18;
    const bub = node(run, run.front, bx, by, 52, 48, svg(BUBBLE, 52, 48), "is-shadow");
    bub.style.transformOrigin = "50% 100%";
    beat(run, bub, [
      pose(0, 0, 0, 10, 0.3),
      pose(170, 1, 0, -4, 1.16),
      pose(280, 1, 0, 0, 0.94),
      pose(380, 1, 0, 0, 1),
      pose(440, 1, 0, 0, 1),
      pose(560, 1, 0, -10, 1, 0, FALL),
      pose(680, 1, 0, 0, 1),
      pose(760, 1, 0, -5, 1, 0, FALL),
      pose(860, 1, 0, 0, 1),
      pose(1500, 1, 0, 0, 1),
      pose(1610, 1, 0, -3, 1.08),
      pose(2000, 0, 0, 8, 0.5),
    ]);
    const body = bub.firstElementChild as SVGElement;
    body.style.transformOrigin = "50% 92%";
    const squash = (t: number, x: number, y: number): [number, { transform: string }] => [
      t,
      { transform: `scale(${x}, ${y})` },
    ];
    beat(run, body, [
      squash(0, 1, 1),
      squash(170, 0.92, 1.1),
      squash(280, 1.08, 0.92),
      squash(380, 1, 1),
      squash(440, 1.06, 0.94),
      squash(500, 0.95, 1.06),
      squash(620, 1, 1),
      squash(680, 1.12, 0.88),
      squash(740, 0.98, 1.03),
      squash(860, 1.06, 0.94),
      squash(940, 1, 1),
    ]);
    const heart = sub(run, bub, svg(glossHeart(`${run.id}h`)));
    heart.style.cssText = "left:13px;top:5px;width:26px;height:26px";
    beat(run, heart, [
      pose(110, 0, 0, 4, 0.3),
      pose(300, 1, 0, 0, 1.35),
      pose(420, 1, 0, 0, 0.92),
      pose(520, 1, 0, 0, 1),
      pose(680, 1, 0, 0, 1),
      pose(740, 1, 0, 0, 1.2),
      pose(820, 1, 0, 0, 1),
      pose(860, 1, 0, 0, 1),
      pose(910, 1, 0, 0, 1.12),
      pose(990, 1, 0, 0, 1),
    ]);
    for (const [dx, dy, s, t, color] of [
      [-38, -8, 17, 300, "gold"],
      [38, -16, 14, 420, "cream"],
      [34, 12, 11, 540, "gold"],
    ] as const) {
      twinkle(run, bx + dx, by + dy, s, t, color);
    }
  },
};

/** warm → close: a heart rises from her chest, fills, swells and bursts into hearts and petals, with a pink glow, a gold ring and a light sheen behind her. */
const bloom: Staging = {
  from: "warm",
  to: "close",
  length: 4400,
  hero: 1500,
  play(run) {
    const { x: cx, y: cy } = run.chest;
    const id = run.id;
    rimGlow(
      run,
      [
        [0, 0],
        [420, 0.95],
        [2800, 0.75],
        [3900, 0],
      ],
      "rose",
    );
    wash(run, cx, cy + 18, 400, 440, "rose", 0.5, [
      [0, 0],
      [500, 0.75],
      [1300, 1],
      [3000, 0.65],
      [4100, 0],
    ]);
    const sheen = node(
      run,
      run.behind,
      run.width / 2,
      cy,
      run.width,
      92,
      '<div class="yui-relation-shift__sheen"></div>',
      "is-band",
    );
    beat(run, sheen, [
      [200, { clipPath: "inset(0 100% 0 0)", opacity: 1 }],
      [650, { clipPath: "inset(0 0% 0 0)", opacity: 1 }],
      [3000, { clipPath: "inset(0 0% 0 0)", opacity: 1 }],
      [3450, { clipPath: "inset(0 0% 0 100%)", opacity: 0.6 }],
    ]);
    beat(
      run,
      sheen.firstElementChild,
      [
        [1380, { transform: "translateX(-90px) skewX(-20deg)", opacity: 0 }],
        [1430, { transform: "translateX(-40px) skewX(-20deg)", opacity: 0.9 }],
        [2100, { transform: `translateX(${run.width + 40}px) skewX(-20deg)`, opacity: 0.9 }],
      ],
      EASE_IN_OUT,
    );
    beat(run, node(run, run.behind, run.width / 2, cy + 60, run.width, 4, "", "is-line"), [
      [330, { clipPath: "inset(0 100% 0 0)" }],
      [780, { clipPath: "inset(0 0% 0 0)" }],
      [2950, { clipPath: "inset(0 0% 0 0)" }],
      [3400, { clipPath: "inset(0 0% 0 100%)" }],
    ]);
    beat(run, node(run, run.front, cx, cy, 270, 270, "", "is-rays"), [
      [1100, { opacity: 0, transform: "rotate(0deg) scale(0.6)" }],
      [1350, { opacity: 0.8, transform: "rotate(10deg) scale(1.05)" }, "linear"],
      [2800, { opacity: 0.5, transform: "rotate(42deg) scale(1.1)" }, "linear"],
      [3300, { opacity: 0, transform: "rotate(52deg) scale(1.12)" }],
    ]);
    const badge = node(
      run,
      run.front,
      cx,
      cy,
      92,
      92,
      svg(
        `<circle cx="46" cy="46" r="40" data-fill="cream" fill-opacity=".22" data-stroke="gold" data-line="2"/><circle cx="46" cy="46" r="44.5" fill="none" data-stroke="gold" stroke-opacity=".5" data-line="1" stroke-dasharray="2 3.2"/>${[45, 135, 225, 315].map((a) => `<path d="M46 0.5l2.6 4-2.6 4-2.6-4z" transform="rotate(${a} 46 46)" data-fill="gold"/>`).join("")}`,
        92,
        92,
      ),
    );
    beat(run, badge, [
      pose(1340, 0, 0, 0, 0.6, -30),
      pose(1520, 1, 0, 0, 1.08, 4),
      pose(1680, 1, 0, 0, 1, 0),
      pose(3000, 1, 0, 0, 1, 12, "linear"),
      pose(3500, 0, 0, -30, 0.9, 16),
    ]);
    const rise = -44;
    const heart = node(
      run,
      run.front,
      cx,
      cy + 44,
      62,
      62,
      svg(
        `${fillHeart(id)}<path d="${HEART}" fill="none" data-stroke="rose-hi" data-line="2.4"/>${GLOSS}`,
      ),
      "is-glow",
    );
    beat(run, heart, [
      pose(0, 0, 0, 10, 0.5),
      pose(300, 1, 0, 0, 0.9),
      pose(1000, 1, 0, rise, 1),
      pose(1100, 1, 0, rise, 0.88),
      pose(1260, 1, 0, rise, 1.45),
      pose(1420, 1, 0, rise, 0.92),
      pose(1560, 1, 0, rise, 1.06),
      pose(1700, 1, 0, rise, 1),
      pose(2200, 1, 0, rise, 1),
      pose(2300, 1, 0, rise, 1.12),
      pose(2440, 1, 0, rise, 1),
      pose(3000, 1, 0, rise, 1),
      pose(3500, 0, 0, rise - 30, 0.9),
    ]);
    beat(
      run,
      heart.querySelector(".lvl"),
      [
        [300, { transform: "translateY(42px)" }],
        [1000, { transform: "translateY(-4px)" }],
      ],
      EASE_IN_OUT,
    );
    loop(
      run,
      heart.querySelector(".wav"),
      [{ transform: "translateX(0)" }, { transform: "translateX(12px)" }],
      {
        duration: 360,
        delay: 300,
        iterations: 2,
      },
    );
    beat(run, node(run, run.front, cx, cy, 80, 80, SHAPE.dot("cream")), [
      pose(1290, 0, 0, 0, 0.4),
      pose(1330, 0.95, 0, 0, 1),
      pose(1520, 0, 0, 0, 1.7),
    ]);
    ring(run, cx, cy, 210, "rose-hi", 1300, 640);
    ring(run, cx, cy, 140, "gold", 1350, 520);
    ring(run, cx, cy, 300, "cream", 1420, 780);
    burst(run, cx, cy, {
      n: 16,
      r0: 60,
      r1: 150,
      t: 1300,
      dur: 950,
      size: 17,
      kinds: ["heart", "heart", "spark", "heart", "dot"],
    });
    const petals: Tone[] = ["rose-hi", "petal", "petal-pale"];
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI / 2 + (i / 11 - 0.5) * Math.PI * 1.6 + (run.random() - 0.5) * 0.3;
      const d = 70 + run.random() * 80;
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d * 0.85;
      const s = 13 + Math.round(run.random() * 6);
      const t0 = 1300 + Math.round(run.random() * 90);
      const t1 = t0 + 280;
      const land = 3300 + Math.round(run.random() * 900);
      const fy = Math.min(dy + 120 + run.random() * 100, 200);
      const sw = 10 + run.random() * 12;
      const r0 = (run.random() - 0.5) * 160;
      const at = (f: number) => Math.round(t1 + (land - t1) * f);
      beat(run, node(run, run.front, cx, cy, s, s, SHAPE.petal(petals[i % 3]!)), [
        pose(t0, 0, 0, 0, 0.4, r0),
        pose(t1, 1, dx, dy, 1, r0 + 60, EASE_IN_OUT),
        pose(at(0.33), 1, dx - sw, dy + (fy - dy) * 0.33, 1, r0 + 140, EASE_IN_OUT),
        pose(at(0.66), 0.9, dx + sw, dy + (fy - dy) * 0.66, 1, r0 + 210, EASE_IN_OUT),
        pose(land, 0, dx - sw * 0.5, fy, 0.9, r0 + 270),
      ]);
    }
    for (const [i, [dx, dy, s, t]] of (
      [
        [-78, -40, 10, 1500],
        [84, -54, 8, 1580],
        [70, 48, 9, 1680],
        [-66, 58, 7, 1760],
        [-12, -92, 9, 1840],
        [104, 6, 7, 1940],
      ] as const
    ).entries()) {
      twinkle(run, cx + dx, cy + dy, s, t, i % 2 ? "cream" : "gold");
    }
    for (let i = 0; i < 8; i++) {
      const x = 30 + run.random() * (run.width - 60);
      const s = 3 + Math.round(run.random() * 3);
      const t0 = 1500 + Math.round(run.random() * 1200);
      const du = 900 + Math.round(run.random() * 400);
      beat(
        run,
        node(
          run,
          run.front,
          x,
          cy + (run.random() - 0.5) * 50,
          s,
          s,
          SHAPE.dot(WARM[1 + (i % 3)]!),
        ),
        [
          pose(t0, 0),
          pose(t0 + 200, 0.9, (run.random() - 0.5) * 8, -10),
          pose(t0 + du, 0, (run.random() - 0.5) * 16, -34 - run.random() * 16),
        ],
      );
    }
  },
};

/** close → warm: her glow fades slowly while a few petals and a small heart drift down. */
const wistful: Staging = {
  from: "close",
  to: "warm",
  length: 3400,
  hero: 1300,
  play(run) {
    const { x, y } = run.chest;
    rimGlow(
      run,
      [
        [0, 0],
        [250, 0.85],
        [600, 0.85],
        [2300, 0],
      ],
      "rose",
    );
    wash(run, x, y + 18, 380, 420, "rose-hi", 0.42, [
      [0, 0],
      [250, 1],
      [600, 1],
      [2400, 0],
    ]);
    drift(run, "petal", "rose-hi", x + 52, y - 24, {
      size: 19,
      t: 450,
      dur: 2600,
      dy: 160,
      sway: 16,
      rot: 150,
    });
    drift(run, "petal", "petal-pale", x - 44, y - 100, {
      size: 16,
      t: 850,
      dur: 2400,
      dy: 140,
      sway: 13,
      rot: -130,
    });
    drift(run, "petal", "petal", x - 64, y + 14, {
      size: 14,
      t: 1300,
      dur: 2000,
      dy: 110,
      sway: 10,
      rot: 110,
    });
    const heart = drift(run, "heart", "rose-faded", x + 40, y - 82, {
      size: 19,
      t: 1150,
      dur: 2200,
      dy: 120,
      sway: 9,
      rot: 16,
    });
    beat(run, heart, [
      [1150, { filter: "saturate(1)" }],
      [3350, { filter: "saturate(0.3)" }],
    ]);
  },
};

/** warm → neutral: a heart over her head drains to a grey outline, with a breath puff, then sinks away. */
const sigh: Staging = {
  from: "warm",
  to: "neutral",
  length: 2800,
  hero: 950,
  play(run) {
    const x = run.head.x;
    const y = run.head.y - 26;
    const end = 1450;
    const heart = node(
      run,
      run.front,
      x,
      y,
      42,
      42,
      svg(
        `${fillHeart(run.id)}<path class="o1" d="${HEART}" fill="none" data-stroke="rose-hi" data-line="2.6"/><path class="o2" d="${HEART}" fill="none" data-stroke="ash-hi" data-line="2.6" opacity="0"/><g class="gl">${GLOSS}</g>`,
      ),
      "is-shadow",
    );
    beat(run, heart, [
      pose(0, 0, 0, 6, 0.7),
      pose(200, 1, 0, -2, 1.08),
      pose(320, 1, 0, 0, 1),
      pose(end, 1, 0, 0, 1),
      pose(end + 130, 1, 0, 3, 1),
      pose(end + 320, 1, 0, 2, 1),
      pose(2100, 1, 0, 2, 1),
      pose(2800, 0, 0, 12, 0.94),
    ]);
    const body = heart.firstElementChild as SVGElement;
    body.style.transformOrigin = "50% 90%";
    beat(run, body, [
      [end, { transform: "scale(1, 1)" }],
      [end + 130, { transform: "scale(1.08, 0.86)" }],
      [end + 320, { transform: "scale(1, 1)" }],
    ]);
    beat(
      run,
      heart.querySelector(".lvl"),
      [
        [450, { transform: "translateY(-6px)" }],
        [end, { transform: "translateY(42px)" }],
      ],
      EASE_IN_OUT,
    );
    loop(
      run,
      heart.querySelector(".wav"),
      [{ transform: "translateX(0)" }, { transform: "translateX(12px)" }],
      {
        duration: 400,
        delay: 450,
        iterations: 3,
      },
    );
    const fade = (sel: string, from: number, to: number, t0: number, t1: number) =>
      beat(
        run,
        heart.querySelector(sel),
        [
          [t0, { opacity: from }],
          [t1, { opacity: to }],
        ],
        EASE_IN_OUT,
      );
    fade(".gl", 1, 0, 450, 800);
    fade(".o1", 1, 0, 700, end);
    fade(".o2", 0, 1, 700, end);
    const puff = node(
      run,
      run.front,
      x - 36,
      y + 10,
      30,
      20,
      svg(
        '<g data-fill="cream" fill-opacity=".9" data-stroke="ash" stroke-opacity=".45" data-line="1.2"><circle cx="20" cy="11" r="5.5"/><circle cx="13" cy="8.5" r="6"/><circle cx="8" cy="12.5" r="4.5"/></g><circle cx="26.5" cy="14.5" r="1.8" data-fill="cream" fill-opacity=".8"/>',
        30,
        20,
      ),
      "is-shadow",
    );
    beat(run, puff, [
      pose(850, 0, 8, 2, 0.5),
      pose(1050, 0.95, -2, 0, 1),
      pose(1750, 0, -22, -6, 1.25),
    ]);
  },
};

/** neutral → cold: a blue-slate cloud drops onto her head, rain and a cool blue shade around her. */
const chill: Staging = {
  from: "neutral",
  to: "cold",
  length: 3400,
  hero: 1350,
  play(run) {
    const x = run.head.x;
    const y = run.head.y - 32;
    rimGlow(
      run,
      [
        [450, 0],
        [1100, 0.85],
        [2600, 0.65],
        [3300, 0],
      ],
      "blue",
    );
    wash(run, run.chest.x, run.chest.y + 48, 400, 480, "blue", 0.6, [
      [400, 0],
      [1200, 1],
      [2600, 0.85],
      [3400, 0],
    ]);
    const cloud = node(
      run,
      run.front,
      x,
      y,
      108,
      58,
      cloudSvg(run.id, "chill-hi", "chill-lo"),
      "is-shadow",
    );
    beat(run, cloud, [
      pose(0, 0, 0, -64, 1, 0, FALL),
      pose(380, 1, 0, 0, 1),
      pose(2600, 1, 0, 0, 1),
      pose(3400, 0, 0, -4, 0.97),
    ]);
    const body = cloud.firstElementChild as SVGElement;
    beat(run, body, [brightness(0, 1), brightness(600, 1), brightness(1500, 0.78)]);
    body.style.transformOrigin = "50% 100%";
    beat(run, body, [
      [380, { transform: "scale(1, 1)" }],
      [440, { transform: "scale(1.1, 0.84)" }],
      [560, { transform: "scale(0.97, 1.04)" }],
      [680, { transform: "scale(1, 1)" }],
    ]);
    rain(run, x, y + 30, {
      n: 22,
      t: 560,
      gap: 90,
      spread: 80,
      dist: 84,
      dur: 400,
      tone: "chill-rain",
      h: 18,
    });
  },
};

/** cold → hostile: a storm cloud, lightning strikes a heart that shatters, a short shake inside the window and a dark ring around her. */
const shatter: Staging = {
  from: "cold",
  to: "hostile",
  length: 3800,
  hero: 1060,
  play(run) {
    const id = run.id;
    const cx = run.head.x - 4;
    const cy = run.head.y - 23;
    const hx = run.head.x + 78;
    const hy = run.head.y + 44;
    beat(
      run,
      node(
        run,
        run.behind,
        run.chest.x,
        run.chest.y + 118,
        run.width,
        run.height,
        "",
        "is-vignette",
      ),
      [
        [0, { opacity: 0 }],
        [300, { opacity: 0.75 }],
        [840, { opacity: 0.75 }],
        [900, { opacity: 1 }],
        [2700, { opacity: 0.9 }],
        [3700, { opacity: 0 }],
      ],
      EASE_IN_OUT,
    );
    const cloud = node(
      run,
      run.front,
      cx,
      cy,
      136,
      72,
      cloudSvg(id, "storm-hi", "storm"),
      "is-storm-shadow",
    );
    beat(run, cloud, [
      pose(0, 0, -30, -36, 0.9),
      pose(300, 1, 0, 0, 1.03),
      pose(380, 1, 0, 0, 1),
      pose(2700, 1, 0, 0, 1),
      pose(3600, 0, -24, -12, 0.92),
    ]);
    beat(
      run,
      cloud.firstElementChild,
      [
        brightness(0, 1),
        brightness(840, 1),
        brightness(870, 2.4),
        brightness(1000, 1),
        brightness(1480, 1),
        brightness(1510, 1.9),
        brightness(1620, 1),
      ],
      "linear",
    );
    loop(
      run,
      cloud.firstElementChild,
      [{ transform: "translateX(-1.5px)" }, { transform: "translateX(1.5px)" }],
      {
        duration: 70,
        delay: 380,
        iterations: 6,
        direction: "alternate",
      },
    );
    const tones = ["faded-hi", "faded-mid", "faded-lo"] as const;
    const heart = node(run, run.front, hx, hy, 46, 46, "", "is-shadow");
    const tremble = [pose(150, 0, 0, 8, 0.7), pose(380, 1, 0, -2, 1.06), pose(480, 1, 0, 0, 1)];
    for (let i = 0; i < 8; i++) {
      const a = 1 + i * 0.5;
      const s = i % 2 ? 1 : -1;
      tremble.push(pose(520 + i * 42, 1, s * a * 1.1, 0, 1, s * a * 2.4, "linear"));
    }
    tremble.push(pose(860, 1, 0, 0, 1.04), pose(1000, 1, 0, 0, 1));
    beat(run, heart, tremble);
    const left = sub(run, heart, halfHeart(id, "l", tones), "50% 88%");
    const right = sub(run, heart, halfHeart(id, "r", tones), "50% 88%");
    const crack = sub(
      run,
      heart,
      svg(
        `<path d="M22 9.5 ${ZIG} 24 41.5" pathLength="1" fill="none" data-stroke="light" data-line="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 1"/>`,
      ),
    );
    beat(
      run,
      crack.querySelector("path"),
      [
        [850, { strokeDashoffset: 1 }],
        [890, { strokeDashoffset: 0 }],
      ],
      "linear",
    );
    beat(run, crack, [
      [0, { opacity: 1 }],
      [1000, { opacity: 1 }],
      [1040, { opacity: 0 }],
    ]);
    beat(run, left, [
      pose(1000, 1),
      pose(1110, 1, -12, -8, 1, -24, FALL),
      pose(1800, 0.9, -28, 150, 1, -70, "linear"),
      pose(2150, 0, -32, 220, 1, -90),
    ]);
    beat(run, right, [
      pose(1000, 1),
      pose(1110, 1, 13, -6, 1, 26, FALL),
      pose(1840, 0.9, 30, 156, 1, 76, "linear"),
      pose(2200, 0, 34, 228, 1, 96),
    ]);
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i / 8 - 0.5) * Math.PI * 1.5 + (run.random() - 0.5) * 0.3;
      const d = 22 + run.random() * 26;
      const s = 5 + Math.round(run.random() * 5);
      const dx = Math.cos(a) * d;
      const dy = Math.sin(a) * d;
      const rot = (run.random() - 0.5) * 540;
      const fall = 150 + run.random() * 90;
      beat(run, node(run, run.front, hx, hy, s, s, SHAPE.shard(i % 3 ? "ash" : tones[1])), [
        pose(1000, 0, 0, 0, 0.6),
        pose(1040, 1, dx * 0.4, dy * 0.4, 1, rot * 0.1),
        pose(1180, 1, dx, dy, 1, rot * 0.3, FALL),
        pose(1880 + Math.round(run.random() * 300), 0, dx * 1.3, dy + fall, 0.8, rot),
      ]);
    }
    burst(run, hx, hy, {
      n: 7,
      r0: 10,
      r1: 24,
      t: 1000,
      dur: 460,
      size: 4,
      kinds: ["dot"],
      tones: ["ash", "cream"],
    });
    const bolt = node(
      run,
      run.front,
      run.head.x + 54,
      run.head.y + 10,
      44,
      52,
      svg(
        '<path d="M8 1 20 19 11 23 34 51" pathLength="1" fill="none" data-stroke="gold" stroke-opacity=".45" data-line="7" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 1"/><path d="M8 1 20 19 11 23 34 51" pathLength="1" fill="none" data-stroke="light" data-line="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 1"/>',
        44,
        52,
      ),
    );
    for (const p of bolt.querySelectorAll("path")) {
      beat(
        run,
        p,
        [
          [830, { strokeDashoffset: 1 }],
          [870, { strokeDashoffset: 0 }],
        ],
        "linear",
      );
    }
    beat(
      run,
      bolt,
      [
        [0, { opacity: 0 }],
        [829, { opacity: 0 }],
        [830, { opacity: 1 }],
        [960, { opacity: 1 }],
        [990, { opacity: 0.3 }],
        [1020, { opacity: 1 }],
        [1180, { opacity: 0 }],
      ],
      "linear",
    );
    rain(run, cx, cy + 22, {
      n: 40,
      t: 950,
      gap: 40,
      spread: 130,
      dist: 140,
      slant: 10,
      dur: 360,
      tone: "storm-rain",
      h: 22,
    });
    // The flash and the shake never play under reduced motion.
    if (run.reduced) return;
    beat(
      run,
      node(run, run.front, run.width / 2, run.height / 2, run.width, run.height, "", "is-flash"),
      [
        [0, { opacity: 0 }],
        [840, { opacity: 0 }],
        [860, { opacity: 0.55 }],
        [1010, { opacity: 0 }],
        [1490, { opacity: 0 }],
        [1510, { opacity: 0.22 }],
        [1640, { opacity: 0 }],
      ],
      "linear",
    );
    for (const el of run.shake) {
      beat(
        run,
        el,
        [
          pose(880, 1, 0, 0),
          pose(915, 1, -6, 2),
          pose(950, 1, 5, -2),
          pose(985, 1, -4, 1),
          pose(1020, 1, 3, -1),
          pose(1080, 1, -1.5, 0),
          pose(1150, 1, 0, 0),
        ],
        "linear",
      );
    }
  },
};

export const STAGINGS = { thaw, clear, pop, bloom, wistful, sigh, chill, shatter } as const;
export type StagingName = keyof typeof STAGINGS;
