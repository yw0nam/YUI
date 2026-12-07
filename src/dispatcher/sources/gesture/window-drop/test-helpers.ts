/** Shared fixtures for the window-drop tests. */

import { vi } from "vitest";
import type { WindowRect } from "../../../../contract";
import type { Footprint } from "../../../../io/window/geometry/footprint";
import type { BusEnvelope, EventBus } from "../../../core/event-bus";

/** Minimal in-memory bus capturing pushes. */
export function makeBus(): { bus: EventBus; pushed: BusEnvelope[] } {
  const pushed: BusEnvelope[] = [];
  const bus: EventBus = {
    push(env) {
      pushed.push(env);
      return true;
    },
    pop() {
      return null;
    },
    snapshot() {
      return [...pushed];
    },
  };
  return { bus, pushed };
}

/** A fake Tauri window whose frame sits at `origin` in screen points. */
export function makeWindow(origin: { x: number; y: number }) {
  return {
    frame: vi.fn(async () => ({ ...origin, width: 400, height: 600 })),
  };
}

export const win = (over: Partial<WindowRect> = {}): WindowRect => ({
  x: 300,
  y: 400,
  width: 520,
  height: 320,
  name: "Other",
  ownerName: "Visual Studio Code",
  pid: 999,
  windowNumber: 7,
  threadsWindow: false,
  ...over,
});

/** A perch probe source whose isPerched() is controllable per tick. */
export function makePerchSource(perched = true) {
  const state = { perched };
  return {
    state,
    renderer: {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => state.perched),
      setPerchTarget: vi.fn(),
    },
    /** The probe's seat over the default pet origin (260, 370). */
    footprint: async () => makeFootprint({ x: 260, y: 370 }),
  };
}

/**
 * Her footprint over `origin`: the seat `seatPx` from it (the probe's seat px), her feet
 * `anchorPx` over it. A null width models a renderer that cannot measure her, which the
 * reader reports as no footprint at all.
 */
export function makeFootprint(
  origin: { x: number; y: number },
  opts: {
    seatPx?: { x: number; y: number };
    charHpx?: number;
    charWpx?: number | null;
    anchorPx?: { x: number; y: number };
  } = {},
): Footprint | null {
  const seatPx = opts.seatPx ?? { x: 40, y: 30 };
  const charHpx = opts.charHpx ?? 200;
  const charWpx = opts.charWpx === undefined ? 160 : opts.charWpx;
  const anchorPx = opts.anchorPx ?? { x: 200, y: 420 };
  if (charWpx === null) return null;
  const feet = { x: origin.x + anchorPx.x, y: origin.y + anchorPx.y };
  return {
    feet,
    box: { x: feet.x - charWpx / 2, y: feet.y - charHpx, width: charWpx, height: charHpx },
    seat: { x: origin.x + seatPx.x, y: origin.y + seatPx.y },
  };
}

/** Default poll cadence in ms (≈1.4 Hz). */
export const DEFAULT_POLL_MS = 700;

/** Advance one poll tick and let all queued microtasks (the await chain) settle. */
export async function tick(): Promise<void> {
  await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS);
}
