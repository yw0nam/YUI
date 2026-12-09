// @vitest-environment jsdom
/**
 * hop.test.ts — the Threads panel's hop when a Thread reaction raises the window: a lift inside the
 * 8px margin, starting from where a live jelly left the panel.
 */

import { afterEach, expect, it, vi } from "vitest";
import { growOpen } from "./grow";
import { hop } from "./hop";

const CHIP = { x: 700, y: 640, width: 150, height: 32 };

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Trace {
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
}

function panel() {
  const el = document.createElement("section");
  const traces: Trace[] = [];
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => {
    traces.push({ frames, options });
    return { finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation;
  });
  el.animate = animate as never;
  return { el, animate, traces };
}

it("lifts the panel at most 8px and never scales it", async () => {
  const { el, animate } = panel();

  await hop(el);

  const frames = animate.mock.calls.flatMap(([f]) => f).map((f) => String(f.transform ?? ""));
  const lifts = frames.flatMap((t) => {
    const m = /translateY\((-?[\d.]+)px\)/.exec(t);
    return m ? [Number(m[1])] : [];
  });
  expect(Math.min(...lifts)).toBe(-8);
  expect(frames.filter((t) => t.includes("scale"))).toEqual([]);
});

it("does not animate under reduced motion", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { el, animate } = panel();

  await hop(el);

  expect(animate).not.toHaveBeenCalled();
});

it("starts the hop from where a live jelly left the panel", async () => {
  const { el, traces } = panel();
  el.animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => {
    traces.push({ frames, options });
    const pending = options.duration === 560;
    const finished = pending
      ? new Promise<Animation>(() => {})
      : Promise.resolve<Animation>({} as Animation);
    return { finished, cancel: vi.fn() } as unknown as Animation;
  }) as never;
  el.getBoundingClientRect = () =>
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
  const real = globalThis.getComputedStyle;
  vi.stubGlobal("getComputedStyle", (target: Element, pseudo?: string | null) => {
    const style = real(target, pseudo);
    if (target !== el) return style;
    return {
      transform: "matrix(1, 0, 0, 1, 0, 0)",
      borderTopLeftRadius: style.borderTopLeftRadius,
      getPropertyValue: (name: string) => style.getPropertyValue(name),
    } as unknown as CSSStyleDeclaration;
  });
  const root = document.createElement("div");
  const content = document.createElement("div");
  content.animate = vi.fn(() => ({
    finished: Promise.resolve(),
    cancel: vi.fn(),
  })) as never;
  await growOpen({ root, panel: el, content }, CHIP, { jelly: true });

  traces.length = 0;
  await hop(el);

  expect(traces[0]?.frames[0]?.transform).toBe("matrix(1, 0, 0, 1, 0, 0)");
  expect(traces[0]?.frames.at(-1)?.transform).toBe("translateY(0px)");
  expect(el.style.transformOrigin).toBe("");
});

/** A panel carrying a live jelly (560ms, never finished) and a hop (480ms) the test settles itself. */
function jellyPanel() {
  const el = document.createElement("section");
  const traces: Trace[] = [];
  const hops: (() => void)[] = [];
  el.animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => {
    traces.push({ frames, options });
    const finished =
      options.duration === 560
        ? new Promise<Animation>(() => {})
        : options.duration === 480
          ? new Promise<Animation>((resolve) => {
              hops.push(() => resolve({} as Animation));
            })
          : Promise.resolve<Animation>({} as Animation);
    return { finished, cancel: vi.fn() } as unknown as Animation;
  }) as never;
  el.getBoundingClientRect = () =>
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
  const real = globalThis.getComputedStyle;
  vi.stubGlobal("getComputedStyle", (target: Element, pseudo?: string | null) => {
    const style = real(target, pseudo);
    if (target !== el) return style;
    return {
      transform: "matrix(1, 0, 0, 1, 0, 0)",
      borderTopLeftRadius: style.borderTopLeftRadius,
      getPropertyValue: (name: string) => style.getPropertyValue(name),
    } as unknown as CSSStyleDeclaration;
  });
  const root = document.createElement("div");
  const content = document.createElement("div");
  content.animate = vi.fn(() => ({
    finished: Promise.resolve(),
    cancel: vi.fn(),
  })) as never;
  const settleHop = (): void => {
    for (const settle of hops.splice(0)) settle();
  };
  return { el, traces, root, content, settleHop };
}

it("replays the sampled jelly about its origin, then clears the origin once the hop settles", async () => {
  const { el, root, content, settleHop } = jellyPanel();
  await growOpen({ root, panel: el, content }, CHIP, { jelly: true });
  expect(el.style.transformOrigin).toBe("50% 0%");

  const running = hop(el);
  expect(el.style.transformOrigin).toBe("50% 0%");

  settleHop();
  await running;

  expect(el.style.transformOrigin).toBe("");
});
