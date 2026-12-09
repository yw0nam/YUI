/** landing.test.ts — her landing bounce on the canvas, and her vanishing from and appearing on it. */

import { afterEach, expect, it, vi } from "vitest";
import { createLanding } from "./landing";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function canvas(finished: Promise<void> = Promise.resolve()) {
  const style = { transformOrigin: "" };
  const origins: string[] = [];
  const cancels: ReturnType<typeof vi.fn>[] = [];
  const animate = vi.fn((_frames: Keyframe[], _opts: KeyframeAnimationOptions) => {
    origins.push(style.transformOrigin);
    const cancel = vi.fn();
    cancels.push(cancel);
    return { finished, cancel };
  });
  return { el: { style, animate } as unknown as HTMLElement, animate, origins, cancels };
}

it.each([
  ["the seat with no origin", undefined, "120px 340px"],
  ["the origin it is given", { x: 30, y: 500 }, "30px 500px"],
])("squashes her about %s", async (_, origin, expected) => {
  const c = canvas();

  await createLanding(c.el, () => ({ x: 120, y: 340 })).land(origin);

  expect(c.origins).toEqual([expected]);
});

it("does not animate without a seat", async () => {
  const c = canvas();

  await createLanding(c.el, () => null).land();

  expect(c.animate).not.toHaveBeenCalled();
});

it.each([
  ["with a seat", { x: 80, y: 300 }, [1, 0], "80px 300px"],
  ["without a seat", null, [1], ""],
] as const)("a second landing %s cancels the one still running", (_name, seat, cancels, origin) => {
  const c = canvas(new Promise(() => {}));
  const seats = [{ x: 120, y: 340 }, seat];
  const { land } = createLanding(c.el, () => seats.shift() ?? null);

  void land();
  void land();

  expect(c.cancels.map((cancel) => cancel.mock.calls.length)).toEqual(cancels);
  expect(c.el.style.transformOrigin).toBe(origin);
});

it("a landing after a vanish cancels the vanish", () => {
  const c = canvas(new Promise(() => {}));
  const landing = createLanding(c.el, () => ({ x: 120, y: 340 }));

  void landing.vanish();
  void landing.land();

  expect(c.cancels.map((cancel) => cancel.mock.calls.length)).toEqual([1, 0]);
});

it("appears by opacity alone", async () => {
  const c = canvas();

  await createLanding(c.el, () => ({ x: 120, y: 340 })).appear();

  expect(c.animate.mock.calls.map(([frames]) => frames)).toEqual([
    [{ opacity: 0 }, { opacity: 1 }],
  ]);
  expect(c.origins).toEqual([""]);
});

it("eases each landing segment from the keyframe that starts it", async () => {
  const c = canvas();

  await createLanding(c.el, () => ({ x: 120, y: 340 })).land();

  const [frames, opts] = c.animate.mock.calls[0];
  expect(frames.map((frame) => frame.easing)).toEqual([
    "ease-in",
    "cubic-bezier(0.22, 1, 0.36, 1)",
    "ease-in",
    "cubic-bezier(0.22, 1, 0.36, 1)",
    undefined,
  ]);
  expect(opts.easing).toBe("linear");
});

it("eases her appearing and vanishing out of the resolved curve", async () => {
  const c = canvas();
  const landing = createLanding(c.el, () => ({ x: 120, y: 340 }));

  await landing.appear();
  await landing.vanish();

  expect(c.animate.mock.calls.map(([, opts]) => opts.easing)).toEqual([
    "cubic-bezier(0.22, 1, 0.36, 1)",
    "cubic-bezier(0.22, 1, 0.36, 1)",
  ]);
});

it("clears its floor timer once the animation finishes early", async () => {
  vi.useFakeTimers();
  const c = canvas();

  await createLanding(c.el, () => ({ x: 120, y: 340 })).land();

  expect(vi.getTimerCount()).toBe(0);
});

it("releases her landing on the floor timer when the animation stays pending", async () => {
  vi.useFakeTimers();
  const clear = vi.spyOn(globalThis, "clearTimeout");
  const c = canvas(new Promise(() => {}));

  const done = createLanding(c.el, () => ({ x: 120, y: 340 })).land();
  await vi.advanceTimersByTimeAsync(680);
  await done;

  expect(clear).toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
