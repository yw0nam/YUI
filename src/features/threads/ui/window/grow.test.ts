// @vitest-environment jsdom
/**
 * grow.test.ts — the Threads window's grow out of the chip, the content fade that rides its last
 * 100ms, and the jelly an automatic open adds beside it.
 */

import { afterEach, expect, it, vi } from "vitest";
import { growOpen, shrinkClose } from "./grow";

const CHIP = { x: 700, y: 640, width: 150, height: 32 };

interface Trace {
  el: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
}

/** `parts`, with a jelly that never settles when `jelly: "pending"`. */
function parts(opts: { jelly?: "pending" } = {}) {
  const root = document.createElement("div");
  const panel = document.createElement("section");
  const content = document.createElement("div");
  panel.getBoundingClientRect = () =>
    ({
      x: 8,
      y: 8,
      left: 8,
      top: 8,
      right: 888,
      bottom: 688,
      width: 880,
      height: 680,
    }) as DOMRect;
  const traces: Trace[] = [];
  for (const el of [panel, content])
    el.animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => {
      traces.push({ el, frames, options });
      const pending = options.duration === 560 && opts.jelly === "pending";
      const finished = pending
        ? new Promise<Animation>(() => {})
        : Promise.resolve<Animation>({} as Animation);
      return { finished, cancel: vi.fn() } as unknown as Animation;
    }) as never;
  return { parts: { root, panel, content }, traces };
}

/** The `scale(x, y)` factors of each keyframe that carries one. */
const scales = (traces: Trace[]): [number, number][] =>
  traces.flatMap(({ frames }) =>
    frames.flatMap((frame) => {
      const m = /scale\(([^,]+),\s*([^)]+)\)/.exec(String(frame.transform ?? ""));
      return m ? [[Number(m[1]), Number(m[2])] as [number, number]] : [];
    }),
  );

/** `getComputedStyle` with `panel`'s transform read as `transform`, as a running jelly leaves it. */
function withPanelTransform(panel: HTMLElement, transform: string, run: () => void): void {
  const real = globalThis.getComputedStyle;
  vi.stubGlobal("getComputedStyle", (el: Element, pseudo?: string | null) => {
    const style = real(el, pseudo);
    if (el !== panel) return style;
    return {
      transform,
      borderTopLeftRadius: style.borderTopLeftRadius,
      getPropertyValue: (name: string) => style.getPropertyValue(name),
    } as unknown as CSSStyleDeclaration;
  });
  try {
    run();
  } finally {
    vi.unstubAllGlobals();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("with jelly, the panel stretches at most the 8px margin wide and tall", async () => {
  const { parts: p, traces } = parts();

  await growOpen(p, CHIP, { jelly: true });

  const factors = scales(traces);
  expect(Math.max(...factors.map(([x]) => x))).toBeCloseTo(1 + 16 / 880, 6);
  expect(Math.max(...factors.map(([, y]) => y))).toBeCloseTo(1 + 8 / 680, 6);
});

it("fades the content in over the grow's last 100ms, after a 180ms delay", async () => {
  const { parts: p, traces } = parts();

  await growOpen(p, CHIP);

  const fade = traces.find((trace) => trace.el === p.content);
  expect(fade?.options).toMatchObject({ duration: 100, delay: 180 });
});

it("returns once the grow and the fade settle, leaving the jelly running", async () => {
  const { parts: p } = parts({ jelly: "pending" });

  const settled = await Promise.race([
    growOpen(p, CHIP, { jelly: true }).then(() => true),
    // A host that holds the jelly must not hold the open, so the grow gets one tick to settle.
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 0)),
  ]);

  expect(settled).toBe(true);
  expect(p.panel.style.clipPath).toBe("");
  expect(p.panel.style.transformOrigin).toBe("50% 0%");
});

it("starts the panel's shrink beside the content's fade, not after it", () => {
  const { parts: p, traces } = parts();
  p.content.animate = vi.fn(() => ({
    finished: new Promise<Animation>(() => {}),
    cancel: vi.fn(),
  })) as never;

  void shrinkClose(p, CHIP);

  expect(traces.some((trace) => trace.el === p.panel && trace.options.duration === 220)).toBe(true);
});

it("a close samples the live jelly and recovers the panel from where it stood", async () => {
  const { parts: p, traces } = parts({ jelly: "pending" });
  await growOpen(p, CHIP, { jelly: true });

  withPanelTransform(p.panel, "matrix(1, 0, 0, 1, 0, 0)", () => {
    void shrinkClose(p, CHIP);
  });

  const recovery = traces.find((trace) => trace.el === p.panel && trace.options.duration === 140);
  expect(recovery?.frames).toEqual([
    { transform: "matrix(1, 0, 0, 1, 0, 0)" },
    { transform: "none" },
  ]);
});
