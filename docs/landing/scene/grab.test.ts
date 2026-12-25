// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Posture } from "../her/body";
import type { Entrance } from "../her/entrance";
import { isPaused, setPaused } from "../shared/pause";
import { createGrab, type GrabDeps } from "./grab";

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

const SEAT_X = 456;

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true });
}

function harness() {
  const handle = document.createElement("button");
  document.body.append(handle);
  handle.setPointerCapture = () => {};
  const calls: string[] = [];
  let posture: Posture = "stand";
  let entrance: Entrance | null = null;
  const body: GrabDeps["body"] = {
    posture: () => posture,
    grab: (at) => {
      calls.push(`grab ${at.x},${at.y}`);
      posture = "drag";
    },
    dragTo: (at) => {
      calls.push(`dragTo ${at.x},${at.y}`);
    },
    release: () => {
      calls.push("release");
      posture = "stand";
    },
    seat: (x) => {
      calls.push(`seat ${x}`);
      posture = "sit";
    },
  };
  const renderer: GrabDeps["renderer"] = {
    getTapPoints: () => null,
    onTick: () => () => {},
    playMotion: (signal) => {
      if (!signal) return null;
      calls.push(`playMotion ${signal.id}`);
      return {
        id: signal.id,
        isActive: () => true,
        release: () => {
          calls.push(`release ${signal.id}`);
          return true;
        },
      };
    },
    showFace: (signal) => {
      calls.push(`showFace ${signal.id}`);
      return {
        release: () => {
          calls.push(`release ${signal.id}`);
        },
        releaseAfterHold: () => {},
      };
    },
  };
  const grab = createGrab({
    handle,
    body,
    renderer,
    entrance: () => entrance,
    seatAt: () => SEAT_X,
  });
  return {
    handle,
    grab,
    calls,
    setEntrance(next: Entrance | null) {
      entrance = next;
    },
  };
}

function deferredEntrance() {
  const stop = new AbortController();
  let end!: () => void;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { stop, done, end: () => end() };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
  setPaused(false);
  document.body.innerHTML = "";
});

describe("createGrab", () => {
  it("a press that moves under 4 px does not pick her up; at 4 px she is picked up from the press point and let go when the pointer ends", () => {
    const h = harness();

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    h.handle.dispatchEvent(pointer("pointermove", 103, 100));
    expect(h.calls).toEqual([]);

    h.handle.dispatchEvent(pointer("pointermove", 104, 100));
    h.handle.dispatchEvent(pointer("pointermove", 130, 120));
    h.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));

    expect(h.calls).toEqual(["grab 100,100", "dragTo 104,100", "dragTo 130,120", "release"]);
  });

  it("a drag while the Entrance plays stops the Entrance and picks her up once it has ended", async () => {
    const h = harness();
    const entrance = deferredEntrance();
    h.setEntrance(entrance);

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    h.handle.dispatchEvent(pointer("pointermove", 104, 100));
    expect(entrance.stop.signal.aborted).toBe(true);
    expect(h.calls).toEqual([]);

    entrance.end();
    await settle();
    h.handle.dispatchEvent(pointer("pointermove", 130, 120));

    expect(h.calls).toEqual(["grab 100,100", "dragTo 130,120"]);
  });

  it("a press let go before the Entrance ends is not picked up, while a later press is picked up from its press point", async () => {
    const h = harness();
    const entrance = deferredEntrance();
    h.setEntrance(entrance);

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    h.handle.dispatchEvent(pointer("pointermove", 104, 100));
    h.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
    entrance.end();
    await settle();
    expect(h.calls).toEqual([]);

    h.setEntrance(null);
    h.handle.dispatchEvent(pointer("pointerdown", 200, 100));
    h.handle.dispatchEvent(pointer("pointermove", 204, 100));
    h.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));

    expect(h.calls).toEqual(["grab 200,100", "dragTo 204,100", "release"]);
  });

  it("a press held 300 ms without moving pats her and ends the pat when the press ends", () => {
    vi.useFakeTimers();
    const h = harness();

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    vi.advanceTimersByTime(299);
    expect(h.calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.calls).toEqual(["playMotion head_pat", "showFace relaxed"]);
    h.handle.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));

    expect(h.calls).toEqual([
      "playMotion head_pat",
      "showFace relaxed",
      "release head_pat",
      "release relaxed",
    ]);
  });

  it("a click without a pointer, as Enter or Space gives, seats her at the terminal's seat point, and a mouse or finger click does not", async () => {
    const h = harness();

    h.handle.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true }));
    await settle();
    expect(h.calls).toEqual([]);
    h.handle.click();
    await settle();

    expect(h.calls).toEqual([`seat ${SEAT_X}`]);
  });

  it("a click while the Entrance plays stops the Entrance and seats her once it has ended", async () => {
    const h = harness();
    const entrance = deferredEntrance();
    h.setEntrance(entrance);

    h.handle.click();
    expect(entrance.stop.signal.aborted).toBe(true);
    expect(h.calls).toEqual([]);

    entrance.end();
    await settle();

    expect(h.calls).toEqual([`seat ${SEAT_X}`]);
  });

  it("picking her up turns the pause off", () => {
    const h = harness();
    setPaused(true);
    expect(isPaused()).toBe(true);

    h.handle.dispatchEvent(pointer("pointerdown", 100, 100));
    h.handle.dispatchEvent(pointer("pointermove", 103, 100));
    expect(isPaused()).toBe(true);
    h.handle.dispatchEvent(pointer("pointermove", 104, 100));

    expect(isPaused()).toBe(false);
  });

  it("seating her turns the pause off", async () => {
    const h = harness();
    setPaused(true);
    expect(isPaused()).toBe(true);

    h.handle.click();
    expect(isPaused()).toBe(false);
    await settle();

    expect(h.calls).toEqual([`seat ${SEAT_X}`]);
  });
});
