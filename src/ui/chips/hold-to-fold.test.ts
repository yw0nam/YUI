// @vitest-environment jsdom
/**
 * hold-to-fold.test.ts — a held press traces the chip's neutral perimeter ring and folds the chips;
 * the ring leaves on a release, a cancel or the fold, and the click that ends a fold is swallowed.
 */

import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdToFold } from "./hold-to-fold";

interface Trace {
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
}

let traces: Trace[];

beforeEach(() => {
  traces = [];
  (Element.prototype as unknown as { animate: unknown }).animate = vi.fn(
    (frames: Keyframe[], options: KeyframeAnimationOptions) => {
      traces.push({ frames, options });
      return { finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation;
    },
  );
});

afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function chip(): HTMLElement {
  const el = document.createElement("button");
  el.className = "yui-threadchip";
  document.body.append(el);
  return el;
}

function press(el: Element, init: PointerEventInit = {}): void {
  el.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, ...init }),
  );
}

function release(el: Element, type = "pointerup", init: PointerEventInit = {}): void {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...init }));
}

/** The ring's stylesheet, or empty while the ring has none. */
const ringCss = (): string =>
  existsSync("src/ui/chips/hold-to-fold.css")
    ? readFileSync("src/ui/chips/hold-to-fold.css", "utf8")
    : "";

it("draws one neutral perimeter ring on the chip and takes it away on dispose", () => {
  const el = chip();
  const fold = holdToFold(el, { setCollapsed: vi.fn() });

  press(el);

  const ring = el.querySelector<HTMLElement>(".yui-hold-ring");
  expect(ring?.getAttribute("aria-hidden")).toBe("true");
  expect(el.classList.contains("yui-hold-ring-host")).toBe(true);
  expect(el.querySelectorAll(".yui-hold-ring")).toHaveLength(1);
  expect(ring?.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 100 32");
  expect(ring?.querySelector(".yui-hold-ring__rect")?.getAttribute("pathLength")).toBe("100");

  fold.dispose();

  expect(el.querySelector(".yui-hold-ring")).toBeNull();
  expect(el.classList.contains("yui-hold-ring-host")).toBe(false);
});

it("sweeps the ring's dash over the 500ms hold and fades it out on release", () => {
  const el = chip();
  holdToFold(el, { setCollapsed: vi.fn() });

  press(el);

  expect(traces).toHaveLength(1);
  const sweep = traces[0]!;
  expect(sweep.options).toMatchObject({ duration: 500, easing: "linear" });
  expect(sweep.frames.map((frame) => frame.strokeDashoffset)).toEqual(["100", "0"]);

  release(el);

  expect(traces).toHaveLength(2);
  const fade = traces[1]!;
  expect(fade.options.duration).toBe(140);
  expect(fade.frames.at(-1)).toMatchObject({ opacity: 0, strokeDashoffset: "100" });
});

it("fades the ring as the hold folds the chip, and swallows that click once", () => {
  vi.useFakeTimers();
  const el = chip();
  const collapsed = { setCollapsed: vi.fn() };
  const fold = holdToFold(el, collapsed);

  press(el);
  vi.advanceTimersByTime(500);

  expect(collapsed.setCollapsed).toHaveBeenCalledExactlyOnceWith(true);
  expect(traces.at(-1)?.options.duration).toBe(140);

  release(el);
  expect(fold.swallowClick()).toBe(true);
  expect(fold.swallowClick()).toBe(false);
});

it("a fold that completes with no release lets the next press hold again and fold again", () => {
  vi.useFakeTimers();
  const el = chip();
  const collapsed = { setCollapsed: vi.fn() };
  holdToFold(el, collapsed);

  press(el);
  vi.advanceTimersByTime(500);
  expect(collapsed.setCollapsed).toHaveBeenCalledExactlyOnceWith(true);

  const drawn = traces.length;
  press(el);
  expect(traces).toHaveLength(drawn + 1);
  vi.advanceTimersByTime(500);

  expect(collapsed.setCollapsed).toHaveBeenCalledTimes(2);
});

it.each([
  ["the dismiss cross", "yui-sigchip__x"],
  ["the group's +N", "yui-sigchip__more"],
])("a press on %s starts no fold ring", (_name, className) => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  host.className = "yui-sigchip";
  const inner = document.createElement("button");
  inner.className = className;
  host.append(inner);
  document.body.append(host);
  const collapsed = { setCollapsed: vi.fn() };
  holdToFold(host, collapsed);

  press(inner);

  expect(host.querySelector(".yui-hold-ring")).toBeNull();
  vi.advanceTimersByTime(500);
  expect(collapsed.setCollapsed).not.toHaveBeenCalled();
});

it("holds one press at a time: a second pointer neither redraws nor releases the first", () => {
  vi.useFakeTimers();
  const el = chip();
  const collapsed = { setCollapsed: vi.fn() };
  holdToFold(el, collapsed);

  press(el, { pointerId: 1 });
  const drawn = traces.length;
  press(el, { pointerId: 2 });
  expect(traces).toHaveLength(drawn);

  release(el, "pointerup", { pointerId: 2 });
  vi.advanceTimersByTime(500);

  expect(collapsed.setCollapsed).toHaveBeenCalledExactlyOnceWith(true);
});

it("ignores a press from a non-primary button", () => {
  vi.useFakeTimers();
  const el = chip();
  const collapsed = { setCollapsed: vi.fn() };
  holdToFold(el, collapsed);

  press(el, { button: 2 });

  expect(el.querySelector(".yui-hold-ring")).toBeNull();
  vi.advanceTimersByTime(500);
  expect(collapsed.setCollapsed).not.toHaveBeenCalled();
});

it("under reduced motion fades the ring in place instead of sweeping its dash", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const el = chip();
  holdToFold(el, { setCollapsed: vi.fn() });

  press(el);

  expect(traces).toHaveLength(1);
  const fade = traces[0]!;
  expect(fade.options.duration).toBe(500);
  expect(fade.frames.map((frame) => frame.strokeDashoffset)).toEqual([undefined, undefined]);
  expect(fade.frames.map((frame) => frame.opacity)).toEqual([0, 1]);
});

it("draws the ring in a neutral hairline, never an amber fill or a scale", () => {
  const css = ringCss();

  expect(css).toMatch(/\.yui-hold-ring__rect \{[^}]*stroke:\s*var\(--yui-text-dim\)/);
  expect(css).not.toMatch(/--yui-accent/);
  expect(css).not.toMatch(/scale\(/);
});
