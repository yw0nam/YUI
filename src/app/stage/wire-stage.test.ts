// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HitTestKnobs } from "../../config/validators/avatar/types";
import type { createHitTestController, HitTestController } from "../../io/window/pet/hit-test";
import { INTERACTIVE_OVERLAY_SELECTORS } from "../../ui/surfaces/interactive-overlay";
import { wireGaze, wireHitTest } from "./wire-stage";

afterEach(() => {
  vi.unstubAllGlobals();
});

const rectOf = (left: number, top: number, right: number, bottom: number): DOMRect =>
  ({ left, top, right, bottom }) as DOMRect;

const knobs = (): HitTestKnobs => ({
  hysteresis_margin_px: 10,
  poll_interval_ms: 50,
  debounce_samples: 2,
  alpha_threshold: 0.5,
});

type Cursor = { x: number; y: number } | null;

const fakeCursor = () => {
  const listeners = new Set<(pos: Cursor) => void>();
  return {
    listeners,
    subscribe: vi.fn((listener: (pos: Cursor) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
    setMoving: vi.fn(),
  };
};

const setupHitTest = (opts: {
  hit?: (x: number, y: number) => boolean;
  overlays?: Record<string, DOMRect[]>;
  passthrough?: boolean;
}) => {
  const order: string[] = [];
  const controller: HitTestController = {
    start: vi.fn(() => void order.push("start")),
    stop: vi.fn(),
    suspend: vi.fn(),
    resume: vi.fn(),
    setPassthrough: vi.fn((on: boolean) => void order.push(`passthrough:${on}`)),
    holdPassthrough: vi.fn(() => () => {}),
    setMoving: vi.fn(),
  };
  const createHitTest = vi.fn<typeof createHitTestController>(() => controller);
  const cursor = fakeCursor();
  const querySelectorAll = vi.fn((selector: string) =>
    (opts.overlays?.[selector] ?? []).map(
      (rect) => ({ getBoundingClientRect: () => rect }) as unknown as HTMLElement,
    ),
  );
  const hitTest = wireHitTest({
    root: { querySelectorAll } as unknown as HTMLElement,
    renderer: { hitTest: opts.hit ?? (() => false) },
    cursor,
    getConfig: knobs,
    createHitTest,
    ...(opts.passthrough !== undefined ? { passthrough: opts.passthrough } : {}),
  });
  return {
    hitTest,
    controller,
    order,
    cursor,
    querySelectorAll,
    createHitTest,
    isOverInteractive: createHitTest.mock.calls[0][0].isOverInteractive,
  };
};

const setupGaze = (initialEnabled: boolean) => {
  const cursor = fakeCursor();
  const setGazeEnabled = vi.fn();
  const setGazeCursor = vi.fn();
  const setReducedMotion = vi.fn();
  const settingsSubscribers = new Set<(state: { enabled: boolean }) => void>();
  let enabled = initialEnabled;
  const teardowns: Array<() => void> = [];
  const gaze = wireGaze({
    renderer: { setGazeEnabled, setGazeCursor, setReducedMotion },
    gazeSettings: {
      get: () => ({ enabled }),
      subscribe: (cb) => {
        settingsSubscribers.add(cb);
        return () => void settingsSubscribers.delete(cb);
      },
    },
    cursor,
    register: (teardown) => void teardowns.push(teardown),
  });
  return {
    gaze,
    listeners: cursor.listeners,
    setGazeEnabled,
    setGazeCursor,
    setReducedMotion,
    settingsSubscribers,
    teardown: () => {
      for (const t of teardowns) t();
    },
    setEnabled: (next: boolean) => {
      enabled = next;
      for (const cb of settingsSubscribers) cb({ enabled: next });
    },
  };
};

describe("wireHitTest", () => {
  it("counts a point on the character as interactive without any rect lookup", () => {
    const s = setupHitTest({ hit: () => true });
    expect(s.isOverInteractive(50, 60, 10)).toBe(true);
    expect(s.querySelectorAll).not.toHaveBeenCalled();
  });

  it("counts a point inside an overlay's margin and rejects one outside it", () => {
    const s = setupHitTest({
      overlays: { [INTERACTIVE_OVERLAY_SELECTORS[0]]: [rectOf(100, 100, 200, 140)] },
    });
    expect(s.isOverInteractive(95, 120, 10)).toBe(true);
    expect(s.isOverInteractive(85, 120, 10)).toBe(false);
  });

  // One selector can name several targets, such as the bubble's two edge buttons.
  it("counts every element a selector matches, not only the first", () => {
    const s = setupHitTest({
      overlays: {
        [INTERACTIVE_OVERLAY_SELECTORS[0]]: [
          rectOf(100, 100, 120, 120),
          rectOf(130, 100, 150, 120),
        ],
      },
    });
    expect(s.isOverInteractive(140, 110, 0)).toBe(true);
  });

  it("starts the controller on the given cursor source and returns it", () => {
    const s = setupHitTest({});
    expect(s.controller.start).toHaveBeenCalledTimes(1);
    expect(s.hitTest).toBe(s.controller);
    const opts = s.createHitTest.mock.calls[0][0];
    expect(opts.moveTarget).toBe(window);
    expect(opts.cursor).toBe(s.cursor);
  });

  it("sets passthrough before start when booted with passthrough on", () => {
    const s = setupHitTest({ passthrough: true });
    expect(s.order).toEqual(["passthrough:true", "start"]);
  });
});

describe("wireGaze", () => {
  it("subscribes the gaze cursor while gaze is on and clears it when turned off", () => {
    const s = setupGaze(true);
    expect(s.setGazeEnabled).toHaveBeenCalledWith(true);
    expect(s.listeners.size).toBe(1);
    for (const listener of s.listeners) listener({ x: 3, y: 4 });
    expect(s.setGazeCursor).toHaveBeenCalledWith({ x: 3, y: 4 });

    s.setEnabled(false);
    expect(s.listeners.size).toBe(0);
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.setGazeCursor).toHaveBeenLastCalledWith(null);

    s.setEnabled(true);
    expect(s.listeners.size).toBe(1);
  });

  it("teardown releases the gaze subscription and the settings subscription", () => {
    const s = setupGaze(true);
    s.teardown();
    expect(s.listeners.size).toBe(0);
    expect(s.settingsSubscribers.size).toBe(0);
  });

  it("pushes the OS reduced-motion preference and each change", () => {
    const listeners: Array<() => void> = [];
    const removeEventListener = vi.fn();
    let matches = true;
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return matches;
      },
      addEventListener: (_type: string, fn: () => void) => {
        listeners.push(fn);
      },
      removeEventListener,
    }));
    const s = setupGaze(true);
    expect(s.setReducedMotion.mock.calls).toEqual([[true]]);

    matches = false;
    for (const fn of listeners) fn();
    expect(s.setReducedMotion.mock.calls).toEqual([[true], [false]]);

    s.teardown();
    expect(removeEventListener).toHaveBeenCalledWith("change", listeners[0]);
  });
});

describe("wireGaze — holdDisabled", () => {
  it("disables gaze and clears the cursor while held, even when the setting is turned on", () => {
    const s = setupGaze(true);
    expect(s.listeners.size).toBe(1);

    s.gaze.holdDisabled("entrance");
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.setGazeCursor).toHaveBeenLastCalledWith(null);
    expect(s.listeners.size).toBe(0);

    // The setting arriving while she is held must not re-enable the gaze.
    s.setEnabled(true);
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.listeners.size).toBe(0);
  });

  it.each([
    true,
    false,
  ])("restores the user's live gaze setting (%s) when the last holder releases", (enabled) => {
    const s = setupGaze(!enabled);
    const release = s.gaze.holdDisabled("entrance");
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.listeners.size).toBe(0);

    s.setEnabled(enabled);
    expect(s.listeners.size).toBe(0);

    release();
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(enabled);
    expect(s.listeners.size).toBe(enabled ? 1 : 0);
  });

  it("stays disabled until the last overlapping holder releases, and a repeated release is a no-op", () => {
    const s = setupGaze(true);
    const entrance = s.gaze.holdDisabled("entrance");
    const stepAside = s.gaze.holdDisabled("step-aside");

    entrance();
    entrance();
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.listeners.size).toBe(0);

    stepAside();
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(true);
    expect(s.listeners.size).toBe(1);
  });

  it("keeps gaze disabled across duplicate holder names and ignores release after teardown", () => {
    const s = setupGaze(true);
    const first = s.gaze.holdDisabled("entrance");
    const second = s.gaze.holdDisabled("entrance");

    first();
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(false);
    expect(s.listeners.size).toBe(0);

    second();
    expect(s.setGazeEnabled).toHaveBeenLastCalledWith(true);
    expect(s.listeners.size).toBe(1);

    const late = s.gaze.holdDisabled("entrance");
    s.setGazeEnabled.mockClear();
    s.teardown();
    late();
    expect(s.listeners.size).toBe(0);
    expect(s.setGazeEnabled).not.toHaveBeenCalled();
  });
});
