// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPat, type PatDeps } from "./pat";

vi.hoisted(() => {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
});

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true });
}

function harness(first = true) {
  let enabled = first;
  let tick = () => {};
  const handle = document.createElement("button");
  document.body.append(handle);
  handle.setPointerCapture = () => {};
  const calls: string[] = [];
  const deps: PatDeps = {
    handle,
    renderer: {
      getTapPoints: () => null,
      onTick: (fn) => {
        tick = () => fn({ dt: 0.1, elapsed: 0, vrm: null as never });
        return () => {};
      },
    },
    acting: {
      react: (reaction) => void calls.push(`react ${reaction}`),
    },
    enabled: () => enabled,
    speak: () => void calls.push("speak"),
  };
  createPat(deps);
  return {
    handle,
    calls,
    sits(on: boolean) {
      enabled = on;
      tick();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("createPat", () => {
  it("a press held 300 ms while she sits pats her and the release ends it", () => {
    const h = harness();

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    vi.advanceTimersByTime(299);
    expect(h.calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.calls).toEqual(["react patted", "speak"]);
    h.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));

    expect(h.calls).toEqual(["react patted", "speak", "react null"]);
  });

  it("her handle takes the keyboard only while a pat counts", () => {
    const h = harness(false);
    h.sits(false);
    expect(h.handle.hidden).toBe(true);

    h.sits(true);
    expect(h.handle.hidden).toBe(false);
  });

  it("a press does nothing while she is not sitting, and Enter on her handle pats for a moment", () => {
    const off = harness(false);
    off.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    vi.advanceTimersByTime(500);
    off.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
    expect(off.calls).toEqual([]);

    const on = harness(true);
    on.handle.click();
    expect(on.calls).toEqual(["react patted", "speak"]);
    vi.advanceTimersByTime(300);
    expect(on.calls).toEqual(["react patted", "speak", "react null"]);
  });
});
