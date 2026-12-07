/**
 * window-drop-source.test.ts — window-drop release → bus envelope producer.
 *
 * The producer translates the Rust `window_drop_release` event into bus
 * envelopes. It is client-firing, backend-bypassed (firing ≠ judgment):
 *  - seat in a window's top-edge catch zone → `user.window_sit_drop` carrying
 *    the chosen (topmost) window rect + the edge in pet-window-local px.
 *  - seat over no window → `user.window_sit_exit`.
 *  - no perch probe (no VRM / projection failed) → `user.window_sit_exit`.
 *
 * The real `perch-geometry` (inCatchZone) is exercised —
 * only the GL/OS seams (renderer probe, the window's frame, list_windows)
 * are mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { avatarFixture } from "../../../../config/load-test-helpers";
import type { WindowRect } from "../../../../contract";
import type { BusEnvelope, EventBus } from "../../../core/event-bus";
import { DEFAULT_POLL_MS, makeBus, makeFootprint, makePerchSource, makeWindow, tick, win } from "./test-helpers";
import {
  createWindowDropSource as createWindowDropSourceImpl,
  type WindowDropSourceDeps,
} from "./window-drop-source";

function createWindowDropSource(
  deps: Omit<
    WindowDropSourceDeps,
    | "getPeekConfig"
    | "getGestureCues"
    | "renderer"
    | "footprint"
    | "sitDown"
    | "windowBounds"
    | "listMonitors"
    | "setGuardPaused"
  > &
    Partial<
      Pick<
        WindowDropSourceDeps,
        | "getPeekConfig"
        | "getGestureCues"
        | "footprint"
        | "sitDown"
        | "windowBounds"
        | "listMonitors"
        | "setGuardPaused"
      >
    > & {
      renderer: Omit<WindowDropSourceDeps["renderer"], "setPerchTarget"> &
        Partial<Pick<WindowDropSourceDeps["renderer"], "setPerchTarget">>;
    },
) {
  return createWindowDropSourceImpl({
    ...deps,
    renderer: { setPerchTarget: () => {}, ...deps.renderer },
    // The drop geometry over whatever frame the test's window reports, unless it names its own.
    footprint:
      deps.footprint ??
      (async () => {
        const frame = await deps.getWindow().frame();
        return makeFootprint({ x: frame.x, y: frame.y });
      }),
    getPeekConfig: deps.getPeekConfig ?? (() => avatarFixture().peek),
    getGestureCues: deps.getGestureCues ?? (() => CUES),
    // The sit-down lands at once unless a test holds it.
    sitDown: deps.sitDown ?? (async () => "done" as const),
    // Off unless a test follows a host: no bounds read, no monitors, nothing to pause.
    windowBounds: deps.windowBounds ?? (async () => null),
    listMonitors: deps.listMonitors ?? (async () => []),
    setGuardPaused: deps.setGuardPaused ?? (() => {}),
  });
}

/** The gesture cues the default fixture hands the source. */
const CUES = avatarFixture().gesture_cues;

const RELEASE_EVENT = "window_drop_release";

/** Gesture cues with an authored context — exercises the perched-on composition. */
const AUTHORED_CUES = {
  drag_held: { label: "dragged around", context: "put me down" },
  window_sit: { label: "sat on window", context: "say something fitting" },
  peek: { label: "peeking", context: "say something playful" },
  dropped: { label: "dropped from mid-air", context: "say something startled" },
};

/** A fake Tauri `listen` that captures the handler so the test can fire releases, each naming the dragged window. */
function makeListen() {
  const handlers: Array<(e: { payload: unknown }) => void> = [];
  const unlisten = vi.fn();
  const listen = vi.fn(async (_event: string, handler: (e: { payload: unknown }) => void) => {
    handlers.push(handler);
    return unlisten;
  });
  function fire(payload: unknown): void {
    for (const h of handlers) h({ payload });
  }
  return { listen, fire, unlisten, handlers };
}

let bus: EventBus;
let pushed: BusEnvelope[];

beforeEach(() => {
  ({ bus, pushed } = makeBus());
});

describe("window-drop-source — perch hit", () => {
  it("pushes user.window_sit_drop with the chosen window rect + edge_local_ypx when the seat lands in a catch zone", async () => {
    // seat probe → pet-window px; the window's frame chosen so the seat lands inside WIN.
    // probe seatPx (40, 30); frame origin (260, 370);
    // seatGlobal = (300, 400), which is the WIN top-left corner.
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const W = win();
    const invoke = vi.fn(async () => [W]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    fire("main");
    await settleRelease();

    expect(invoke).toHaveBeenCalledWith("list_windows");
    expect(pushed).toHaveLength(2);
    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    expect(env.source).toBe("os_event_watcher");
    expect(env.payload?.app).toBe("Visual Studio Code");
    expect(env.payload?.window_title).toBe("Other");
    // edge_local_ypx = W.y - origin.y = 400 - 370 = 30.
    expect(env.payload?.edge_local_ypx).toBeCloseTo(30, 6);
  });

  it("also pushes proactive.window_sit carrying the label-only cue", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const W = win({ name: "Notes" });
    const invoke = vi.fn(async () => [W]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const env = pushed.find((e) => e.event_name === "proactive.window_sit")!;
    expect(env.source).toBe("os_event_watcher");
    expect(env.payload).toEqual({
      cue_id: "window_sit",
      label: CUES.window_sit.label,
    });
    expect(env.payload).not.toHaveProperty("context");
  });

  it("composes the sat-on window name into an authored window_sit context", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const W = win({ name: "Notes" });
    const invoke = vi.fn(async () => [W]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      getGestureCues: () => AUTHORED_CUES,
    });
    await source.start();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const env = pushed.find((e) => e.event_name === "proactive.window_sit")!;
    expect(env.payload?.context).toBe("say something fitting (currently perched on: Notes)");
  });

  it("proactive.window_sit context has no perch suffix when the target window has no name", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const W = win({ name: null });
    const invoke = vi.fn(async () => [W]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      getGestureCues: () => AUTHORED_CUES,
    });
    await source.start();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const env = pushed.find((e) => e.event_name === "proactive.window_sit")!;
    expect(env.payload?.context).toBe("say something fitting");
  });

  it("chooses the topmost (first front-to-back) window when several overlap the seat", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    // Distinct top edges (both catch the seat at global y=400) so the emitted
    // edge_local_ypx reveals which window won: top y=400 → 30, back y=440 → 70.
    const top = win({ name: "Top", pid: 1, y: 400 });
    const back = win({ name: "Back", pid: 2, y: 440 });
    // list_windows is front-to-back → first match (top) wins.
    const invoke = vi.fn(async () => [top, back]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    fire("main");
    await settleRelease();

    expect(pushed).toHaveLength(2);
    // edge = top.y - origin.y = 400 - 370 = 30 (back would give 70).
    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    expect(env.payload?.edge_local_ypx).toBeCloseTo(30, 6);
  });
});

describe("window-drop-source — sit-down before the drop", () => {
  function deferred() {
    let resolve!: (value: "done" | "lost") => void;
    const promise = new Promise<"done" | "lost">((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  it("pushes the cue at drop time and the drop once the sit-down lands", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const sit = deferred();
    const sitDown = vi.fn(() => sit.promise);

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen, sitDown });
    await source.start();
    fire("main");
    await settleRelease();

    expect(sitDown).toHaveBeenCalledTimes(1);
    expect(pushed.map((e) => e.event_name)).toEqual(["proactive.window_sit"]);
    expect(source.armedSit()).toBeNull();

    sit.resolve("done");
    await settleRelease();

    expect(pushed.map((e) => e.event_name)).toEqual([
      "proactive.window_sit",
      "user.window_sit_drop",
    ]);
    expect(source.armedSit()).toEqual({ windowNumber: 7, origin: "commit", charHpx: 200 });
  });

  it("arms on the host's rect as it is when the sit lands, not as it was at the drop", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    // The host slides 30 px down while the sit-down plays.
    let stack = [win()];
    const invoke = vi.fn(async () => stack);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const sit = deferred();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      sitDown: () => sit.promise,
    });
    await source.start();
    fire("main");
    await settleRelease();
    stack = [win({ y: 430 })];
    sit.resolve("done");
    await settleRelease();

    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    // edge_local_ypx = 430 - 740/2.
    expect(env.payload?.edge_local_ypx).toBeCloseTo(60, 6);
    expect(invoke).toHaveBeenCalledTimes(2);
    // Armed on the fresh rect: the poll's first tick reads the same list and holds.
    vi.useFakeTimers();
    try {
      await vi.advanceTimersByTimeAsync(700);
    } finally {
      vi.useRealTimers();
    }
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("reports a miss when the host has gone by the time the sit-down lands", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    let stack = [win()];
    const invoke = vi.fn(async () => stack);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();
    const sit = deferred();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      onDragMiss,
      sitDown: () => sit.promise,
    });
    await source.start();
    fire("main");
    await settleRelease();
    stack = [];
    sit.resolve("done");
    await settleRelease();

    expect(pushed.map((e) => e.event_name)).toEqual([
      "proactive.window_sit",
      "user.window_sit_exit",
    ]);
    expect(source.armedSit()).toBeNull();
    expect(onDragMiss).toHaveBeenCalledTimes(1);
  });

  it("pushes only the cue, arms nothing and reports no miss when the sit-down is lost", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      onDragMiss,
      sitDown: async () => "lost",
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(pushed.map((e) => e.event_name)).toEqual(["proactive.window_sit"]);
    expect(source.armedSit()).toBeNull();
    expect(onDragMiss).not.toHaveBeenCalled();
  });
});

describe("window-drop-source — no perch", () => {
  it("pushes user.window_sit_exit when the matched window's edge is covered by a front window at the seat", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    // seatGlobal = (300, 400). Front's RECT contains the seat (its surface is what
    // the user sees there) but its own top-edge catch zone ([44,146]) does not;
    // Behind's catch zone does (top edge at y=400). Perching on Behind would seat
    // the character on an invisible edge — must be a miss, not a drop.
    const front = win({ name: "Front", x: 100, y: 100, width: 600, height: 700, windowNumber: 11 });
    const behind = win({ name: "Behind", windowNumber: 22 });
    const invoke = vi.fn(async () => [front, behind]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("user.window_sit_exit");
    expect(pushed[0].payload).toBeUndefined();
  });

  it("pushes user.window_sit_exit (no payload) when the seat is over no window", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    // window far away from the seat global point → no catch.
    const invoke = vi.fn(async () => [win({ x: 5000, y: 5000 })]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("user.window_sit_exit");
    expect(pushed[0].payload).toBeUndefined();
  });

  it("pushes user.window_sit_exit and never calls list_windows when getPerchProbe() is null", async () => {
    const renderer = { getPerchProbe: vi.fn(() => null), isPerched: vi.fn(() => true) };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, footprint: async () => null, invoke, getWindow, listen });
    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await Promise.resolve();
    await Promise.resolve();

    expect(invoke).not.toHaveBeenCalled();
    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("user.window_sit_exit");
    expect(pushed[0].payload).toBeUndefined();
  });

  it("pushes nothing when the seat is over no window and nothing was held at pickup", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const invoke = vi.fn(async () => [win({ x: 5000, y: 5000 })]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen, onDragMiss });
    await source.start();
    fire("main");
    await settleRelease();

    expect(pushed).toEqual([]);
    expect(onDragMiss).toHaveBeenCalledTimes(1);
  });

  it("pushes nothing when getPerchProbe() is null and nothing was held at pickup", async () => {
    const renderer = { getPerchProbe: vi.fn(() => null), isPerched: vi.fn(() => false) };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, footprint: async () => null, invoke, getWindow, listen });
    await source.start();
    fire("main");
    await settleRelease();

    expect(pushed).toEqual([]);
  });
});

describe("window-drop-source — side peek drop", () => {
  it.each([
    ["left", 200, 200],
    ["right", 720, 720],
  ] as const)("pushes user.peek_drop with side %s and its resolved local target", async (side, seatX, edgeLocalXpx) => {
    vi.useFakeTimers();
    const peek = { active: true };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: seatX, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const target = win({ x: 300, y: 100, width: 520, height: 500, windowNumber: 42 });
    const invoke = vi.fn(async () => [target]);
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 100, y: 0 }, { seatPx: { x: seatX, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 100, y: 0 }),
      listen,
      peekActive: () => peek.active,
    });

    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)).toMatchObject({
      event_name: "user.peek_drop",
      source: "os_event_watcher",
      payload: {
        side,
        app: "Visual Studio Code",
        window_title: "Other",
        target_local_xpx: side === "left" ? edgeLocalXpx + 24 : edgeLocalXpx - 24,
      },
    });

    invoke.mockImplementation(async () => []);
    await tick();
    expect(pushed.at(-1)?.event_name).toBe("user.peek_exit");
    vi.useRealTimers();
  });

  it("reads configured catch-band fractions for each drop", async () => {
    const peek = {
      side_out_frac: 0.1,
      side_in_frac: 0.1,
      inset_frac: 0.12,
      mirror_side: "right" as const,
    };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 250, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const target = win({ x: 300, y: 100, width: 520, height: 500 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 250, y: 300 } }),
      invoke: vi.fn(async () => [target]),
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      getPeekConfig: () => peek,
    });

    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_exit");

    peek.side_out_frac = 0.3;
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)).toMatchObject({
      event_name: "user.peek_drop",
      payload: { side: "left", target_local_xpx: 324 },
    });
  });

  it("gives a top-edge candidate precedence over a side-edge candidate", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 300, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const side = win({ x: 320, y: 150, height: 500, windowNumber: 11 });
    const top = win({ x: 100, y: 300, width: 500, windowNumber: 22 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 300, y: 300 } }),
      invoke: vi.fn(async () => [side, top]),
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      peekActive: () => true,
    });

    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed).toHaveLength(2);
    // 300 is the top candidate's own top edge (the side candidate's is 150): the
    // top edge won the drop, so the sit drop carries its geometry.
    expect(pushed.find((e) => e.event_name === "user.window_sit_drop")).toMatchObject({
      source: "os_event_watcher",
      payload: { edge_local_ypx: 300, app: "Visual Studio Code", window_title: "Other" },
    });
  });

  it("composes the side-target window name into an authored peek context", async () => {
    vi.useFakeTimers();
    const peek = { active: true };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 200, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const target = win({
      x: 300,
      y: 100,
      width: 520,
      height: 500,
      windowNumber: 42,
      name: "Terminal",
    });
    const invoke = vi.fn(async () => [target]);
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 100, y: 0 }, { seatPx: { x: 200, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 100, y: 0 }),
      listen,
      peekActive: () => peek.active,
      getGestureCues: () => AUTHORED_CUES,
    });

    await source.start();
    fire("main");
    await settleRelease();

    const env = pushed.find((e) => e.event_name === "proactive.peek")!;
    expect(env.payload?.context).toBe("say something playful (currently perched on: Terminal)");
    vi.useRealTimers();
  });

  it("also pushes proactive.peek carrying the label-only cue", async () => {
    vi.useFakeTimers();
    const peek = { active: true };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 200, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const target = win({
      x: 300,
      y: 100,
      width: 520,
      height: 500,
      windowNumber: 42,
      name: "Terminal",
    });
    const invoke = vi.fn(async () => [target]);
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 100, y: 0 }, { seatPx: { x: 200, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 100, y: 0 }),
      listen,
      peekActive: () => peek.active,
    });

    await source.start();
    fire("main");
    await settleRelease();

    const env = pushed.find((e) => e.event_name === "proactive.peek")!;
    expect(env.source).toBe("os_event_watcher");
    expect(env.payload).toEqual({ cue_id: "peek", label: CUES.peek.label });
    expect(env.payload).not.toHaveProperty("context");
    vi.useRealTimers();
  });

  it("proactive.peek context has no perch suffix when the side target has no name", async () => {
    vi.useFakeTimers();
    const peek = { active: true };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 200, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const target = win({
      x: 300,
      y: 100,
      width: 520,
      height: 500,
      windowNumber: 42,
      name: null,
    });
    const invoke = vi.fn(async () => [target]);
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 100, y: 0 }, { seatPx: { x: 200, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 100, y: 0 }),
      listen,
      peekActive: () => peek.active,
      getGestureCues: () => AUTHORED_CUES,
    });

    await source.start();
    fire("main");
    await settleRelease();

    const env = pushed.find((e) => e.event_name === "proactive.peek")!;
    expect(env.payload?.context).toBe("say something playful");
    vi.useRealTimers();
  });

  it("treats a covered side candidate as a miss", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 300, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const cover = win({ x: 0, y: 0, width: 1000, height: 1000, windowNumber: 11 });
    const behind = win({ x: 300, y: 100, height: 500, windowNumber: 22 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 300, y: 300 } }),
      invoke: vi.fn(async () => [cover, behind]),
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      peekActive: () => true,
    });

    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await settleRelease();
    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("user.window_sit_exit");
  });
});

describe("window-drop-source — lifecycle + degrade", () => {
  it("start() registers the release listener", async () => {
    const renderer = { getPerchProbe: vi.fn(() => null), isPerched: vi.fn(() => true) };
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    expect(listen).toHaveBeenCalledWith(RELEASE_EVENT, expect.any(Function));
  });

  it("stop() unlistens the release listener", async () => {
    const renderer = { getPerchProbe: vi.fn(() => null), isPerched: vi.fn(() => true) };
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, unlisten } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    source.stop();
    expect(unlisten).toHaveBeenCalled();
  });

  it("does not throw to the caller when invoke('list_windows') rejects", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => {
      throw new Error("IPC boom");
    });
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    expect(() => fire("main")).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    // degraded: nothing pushed, but no throw.
    expect(pushed).toHaveLength(0);
  });

  it("ignores a malformed release payload without throwing", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    expect(() => fire(null)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    // The release point is unused by the seat-based hit-test, so a malformed
    // payload still drives a probe-based decision — but it must never throw.
  });
});

// ── Occlusion-aware perch detach poll ───────────────────────────────────────
//
// After a successful drop arms the poll, ~1.4 Hz it re-checks whether the
// armed window (tracked by windowNumber) detached: gone from the list, covered
// by an earlier z-order window, or moved more than MOVE_TH from its arm-time
// top-left. Loss fires user.window_sit_exit through the bus and disarms. Geometry seam:
// seatPx (40,30) · origin (260,370) → seatGlobal (300,400), which is the
// top-left corner of the default win() — so the default window contains the seat.

/** Fire a release and flush the onRelease async chain (frame/invoke + arm). */
async function settleRelease(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

describe("window-drop-source — placement over a running follow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a host move during the placement's own window move does not move the pet window again", async () => {
    const host = { rect: win({ windowNumber: 42, ownerName: "Code" }) };
    const target = win({ windowNumber: 55, ownerName: "Notes", x: 700 });
    let origin = { x: 260, y: 370 };
    // The host slides while the placement's move is in flight, long enough for several follow steps.
    const moveTo = vi.fn(async (x: number, y: number) => {
      origin = { x, y };
      host.rect = { ...host.rect, y: host.rect.y + 60 };
      await vi.advanceTimersByTimeAsync(48);
    });
    const source = createWindowDropSource({
      bus,
      renderer: makePerchSource().renderer,
      invoke: vi.fn(async () => [target, host.rect]),
      getWindow: () => ({
        frame: async () => ({ ...origin, width: 400, height: 600 }),
        moveTo,
      }),
      listen: makeListen().listen,
      windowBounds: async (n) => (n === 42 ? host.rect : null),
    });
    source.adoptSit(42, { x: host.rect.x, y: host.rect.y }, 200, "adopt");
    await vi.advanceTimersByTimeAsync(32);

    await source.placeOn({ kind: "sit", app: "Notes" });

    expect(moveTo).toHaveBeenCalledTimes(1);
  });
});

describe("window-drop-source — peek loss poll", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function armPeek() {
    const state = { active: true, probe: true };
    const renderer = {
      getPerchProbe: vi.fn(() =>
        state.probe ? { seatPx: { x: 300, y: 300 }, charHpx: 200 } : null,
      ),
      isPerched: vi.fn(() => false),
    };
    const armed = win({ x: 300, y: 100, width: 520, height: 500, windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () =>
        state.probe ? makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 300, y: 300 } }) : null,
      invoke,
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      peekActive: () => state.active,
    });
    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.peek_drop");
    return { source, state, renderer, armed, invoke };
  }

  it("pushes user.peek_exit when the armed window is gone", async () => {
    const { invoke } = await armPeek();
    invoke.mockImplementation(async () => []);
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.peek_exit")).toHaveLength(1);
  });

  it("pushes user.peek_exit after a moved window exceeds the debounce", async () => {
    const { armed, invoke } = await armPeek();
    invoke.mockImplementation(async () => [{ ...armed, x: armed.x + 20 }]);
    await tick();
    expect(pushed.some((e) => e.event_name === "user.peek_exit")).toBe(false);
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.peek_exit")).toHaveLength(1);
  });

  it("still detects peek movement after the renderer probe disappears", async () => {
    const { state, armed, invoke } = await armPeek();
    state.probe = false;
    invoke.mockImplementation(async () => [{ ...armed, y: armed.y + 20 }]);
    await tick();
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.peek_exit")).toHaveLength(1);
  });

  it("does not exit peek when a front window covers the seat", async () => {
    const { armed, invoke } = await armPeek();
    const cover = win({ x: 0, y: 0, width: 1000, height: 1000, windowNumber: 99 });
    invoke.mockImplementation(async () => [cover, armed]);
    await tick();
    await tick();
    await tick();
    expect(pushed.some((e) => e.event_name === "user.peek_exit")).toBe(false);
  });

  it("silently disarms when peek intent is inactive", async () => {
    const { state, invoke } = await armPeek();
    state.active = false;
    invoke.mockImplementation(async () => []);
    await tick();
    await tick();
    expect(pushed.some((e) => e.event_name === "user.peek_exit")).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("disarm invalidates an in-flight tick so it cannot emit a second exit", async () => {
    let tickCb: (() => void) | null = null;
    const fakeSetInterval = ((cb: () => void) => {
      tickCb = cb;
      return 1 as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval;
    const fakeClearInterval = (() => {
      tickCb = null;
    }) as typeof clearInterval;
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 300, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
    };
    const armed = win({ x: 300, y: 100, height: 500, windowNumber: 42 });
    const far = win({ x: 5000, y: 5000, windowNumber: 77 });
    let resolveTick!: (windows: WindowRect[]) => void;
    const pendingTick = new Promise<WindowRect[]>((resolve) => (resolveTick = resolve));
    let call = 0;
    const invoke = vi.fn(async () => {
      call++;
      if (call === 1) return [armed];
      if (call === 2) return pendingTick;
      return [far];
    });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 300, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      peekActive: () => true,
      setInterval: fakeSetInterval,
      clearInterval: fakeClearInterval,
    });
    await source.start();
    fire("main");
    await settleRelease();

    (tickCb as (() => void) | null)?.();
    await Promise.resolve();
    await Promise.resolve();
    source.notePickup();
    fire("main");
    await settleRelease();
    expect(pushed.filter((e) => e.event_name.endsWith("_exit"))).toHaveLength(1);

    resolveTick([]);
    await settleRelease();
    expect(pushed.filter((e) => e.event_name.endsWith("_exit"))).toHaveLength(1);
  });
});

describe("window-drop-source — occlusion poll arm/hold (J1)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("arms the poll on a successful drop", async () => {
    const { renderer } = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });

    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_drop");

    // poll now armed: a tick with the unchanged list HOLDS (no exit).
    await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("a tick immediately after the drop with an unchanged list HOLDS (no self-detach)", async () => {
    const { renderer } = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });

    await source.start();
    fire("main");
    await settleRelease();

    await tick();
    await tick();
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(0);
  });
});

describe("window-drop-source — occlusion poll default cadence (J1b)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires the poll tick at ~700ms (≈1.4 Hz)", async () => {
    const { renderer } = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });

    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_drop");

    // Window now absent → an unambiguous loss fires exit on the first tick.
    invoke.mockImplementation(async () => []);

    // Just shy of the cadence: no tick yet.
    await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS - 1);
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);

    // Crossing 700ms total fires the tick → exit.
    await vi.advanceTimersByTimeAsync(1);
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });
});

describe("window-drop-source — occlusion poll loss + debounce (J2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function armOn(_armed: WindowRect, lists: WindowRect[][]) {
    const { renderer } = makePerchSource();
    const invoke = vi.fn(async () => lists[0]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    invoke.mockImplementation(async () => lists[0]);
    fire("main");
    await settleRelease();
    return { invoke, lists };
  }

  it("a window above that covers the seat detaches after 2 ticks (ambiguous loss)", async () => {
    const armed = win({ name: "Armed", windowNumber: 42 });
    const cover = win({ name: "Cover", windowNumber: 99 }); // same rect → contains seat (300,400)
    const { invoke } = await armOn(armed, [[armed]]);

    invoke.mockImplementation(async () => [cover, armed]); // cover is ABOVE armed.
    await tick(); // lostStreak = 1 → no exit yet.
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
    await tick(); // lostStreak = 2 → detach.
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("the armed window absent/closed detaches on the FIRST tick (unambiguous loss)", async () => {
    const armed = win({ name: "Armed", windowNumber: 42 });
    const stranger = win({ name: "Stranger", windowNumber: 7 });
    const { invoke } = await armOn(armed, [[armed]]);

    invoke.mockImplementation(async () => [stranger]); // armed (42) is gone.
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("a window whose top edge is only in the U-band above the armed window does NOT detach (S1)", async () => {
    const armed = win({ name: "Armed", windowNumber: 42 });
    // A window above whose top is within the catch U-band (0.28*200=56px above
    // seat.y 400 → y≥344) but which does NOT cover the seat point: its bottom
    // edge sits above the seat (does not contain (300,400)).
    const grazing = win({
      name: "Grazing",
      windowNumber: 99,
      x: 300,
      y: 360,
      width: 520,
      height: 20,
    });
    const { invoke } = await armOn(armed, [[armed]]);

    invoke.mockImplementation(async () => [grazing, armed]);
    await tick();
    await tick();
    await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("a single covered tick followed by an uncovered tick does NOT detach (debounce ride-out)", async () => {
    const armed = win({ name: "Armed", windowNumber: 42 });
    const cover = win({ name: "Cover", windowNumber: 99 });
    const { invoke } = await armOn(armed, [[armed]]);

    invoke.mockImplementation(async () => [cover, armed]); // covered.
    await tick(); // lostStreak = 1.
    invoke.mockImplementation(async () => [armed]); // uncovered again.
    await tick(); // held → streak reset.
    invoke.mockImplementation(async () => [cover, armed]); // covered again.
    await tick(); // lostStreak = 1 (reset earlier) → still no exit.
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });
});

describe("window-drop-source — occlusion poll lifecycle + races (J3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("disarms on a miss (own exit) — no further ticks fire exit", async () => {
    const { renderer } = makePerchSource();
    // seat over no window → onRelease pushes exit, never arms.
    const invoke = vi.fn(async () => [win({ x: 5000, y: 5000 })]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();
    source.adoptSit(1, { x: 0, y: 0 }, 200, "adopt");
    source.notePickup();
    fire("main");
    await settleRelease();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);

    invoke.mockImplementation(async () => [win({ windowNumber: 12345 })]);
    await tick();
    await tick();
    // not armed → poll does nothing.
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("a miss after a pickup from a sit pushes the exit though the poll disarmed meanwhile", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    source.adoptSit(42, { x: armed.x, y: armed.y }, 200, "adopt");

    source.notePickup();
    probe.state.perched = false;
    await tick();
    expect(source.armedSit()).toBeNull();
    expect(pushed).toEqual([]);

    invoke.mockImplementation(async () => [win({ x: 5000, y: 5000 })]);
    fire("main");
    await settleRelease();
    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);

    // The capture belongs to one release; the next miss without a pickup stays silent.
    fire("main");
    await settleRelease();
    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);
  });

  it("a miss after a pickup from a suspended sit pushes the exit", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [win({ x: 5000, y: 5000 })]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    source.adoptSit(42, { x: armed.x, y: armed.y }, 200, "adopt");
    source.suspendSit();

    source.notePickup();
    source.abandonSit();
    fire("main");
    await settleRelease();

    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);
  });

  it("a fresh drop re-arms with the new windowNumber", async () => {
    const { renderer } = makePerchSource();
    const winA = win({ name: "A", windowNumber: 1 });
    const winB = win({ name: "B", windowNumber: 2 });
    const invoke = vi.fn(async () => [winA]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    await source.start();

    invoke.mockImplementation(async () => [winA]);
    fire("main");
    await settleRelease(); // armed on 1.

    invoke.mockImplementation(async () => [winB]); // re-drop onto B.
    fire("main");
    await settleRelease(); // re-armed on 2.

    // Only B present now → armed on 2 holds; remove 2 to prove the new arm is live.
    invoke.mockImplementation(async () => [winA]); // 2 gone, only 1 left → lost.
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("a tick where isPerched()===false disarms silently (no exit pushed)", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();

    // perch ended elsewhere (manual re-grab / dev exit).
    probe.state.perched = false;
    // make the list "lost" too, to prove the silent disarm wins over a loss.
    invoke.mockImplementation(async () => []);
    await tick();
    await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("an in-flight re-arm discards the stale tick result (S3 pollGen)", async () => {
    // Drive the poll tick manually via a captured-callback interval so the await
    // boundary is deterministic: start a tick (gen 1, list_windows blocked), let a
    // fresh drop re-arm (gen 2) mid-await, then resolve the stale list as EMPTY.
    // For the re-armed window 77 an empty list reads as an unambiguous loss and
    // would detach on the FIRST tick — the pollGen guard must discard it instead.
    let tickCb: (() => void) | null = null;
    const fakeSetInterval = ((cb: () => void) => {
      tickCb = cb;
      return 1 as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval;
    const fakeClearInterval = (() => {
      tickCb = null;
    }) as typeof clearInterval;

    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const fresh = win({ name: "Fresh", windowNumber: 77 });
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();

    let releaseTickList!: (v: WindowRect[]) => void;
    const tickPending = new Promise<WindowRect[]>((res) => (releaseTickList = res));
    let call = 0;
    const invoke = vi.fn(async () => {
      call++;
      if (call <= 2) return [armed]; // drop #1: the drop read, then the seat's own → arm 42.
      if (call === 3) return tickPending; // poll tick (gen 1) → blocks on the await.
      return [fresh]; // drop #2 (arm 77) + any later tick.
    });

    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
      setInterval: fakeSetInterval,
      clearInterval: fakeClearInterval,
    });
    await source.start();

    fire("main");
    await settleRelease(); // armed on 42, gen = 1, tickCb captured.

    // Fire one poll tick — it reaches the blocked list_windows (call #2) and awaits.
    // ponytail: cast — TS CFA narrows the closure-assigned `let` to null here.
    const tickRun = (async () => (tickCb as (() => void) | null)?.())();
    await Promise.resolve();
    await Promise.resolve();

    // A fresh drop arrives mid-await → re-arms on 77, bumping pollGen to 2.
    fire("main");
    await settleRelease(); // re-armed on 77, gen = 2.

    // Resolve the STALE (gen-1) list as EMPTY → would detach the live 77, but the
    // captured gen (1) ≠ live gen (2) must discard the result.
    releaseTickList([]);
    await tickRun;
    await settleRelease();

    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("detaches cleanly when the window vanishes between getPerchProbe and invoke", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();

    // probe still ok, but the armed window is absent from the fresh list → first-tick detach.
    invoke.mockImplementation(async () => []);
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("a mid-drag tick fires exit at most once and does not double-fire against the release", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();

    // Mid-drag: perch still true on screen but the armed window has gone (re-grab) →
    // first-tick unambiguous detach (one exit).
    invoke.mockImplementation(async () => []);
    await tick();
    // The release then resolves over no window → onRelease pushes its own exit, but the
    // poll already disarmed, so no poll double-fire.
    invoke.mockImplementation(async () => [win({ x: 5000, y: 5000, windowNumber: 1 })]);
    fire("main");
    await settleRelease();

    // Exactly: one poll exit + one release exit = 2, never a poll double-fire on later ticks.
    const before = pushed.filter((e) => e.event_name === "user.window_sit_exit").length;
    await tick();
    await tick();
    const after = pushed.filter((e) => e.event_name === "user.window_sit_exit").length;
    expect(after).toBe(before); // disarmed → no further poll exits.
  });

  it("stop() halts the poll — no exit after disposal", async () => {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();

    source.stop();
    invoke.mockImplementation(async () => []); // would be lost if polled.
    await tick();
    await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });
});

// ── Arm-baseline delta hold test (perch false-detach) ───────────────────────
//
// The held-perch test is "did the armed window MOVE from its arm-time position",
// not "is the seat still inside the window". A seat parked a few px above the
// window's top edge (animation bob + the drop/hold catch-zone asymmetry) yields
// zero window displacement → no false detach. Genuine window moves and occlusion
// still detach.

describe("window-drop-source — arm-baseline detach policy (#191)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Arm with a window whose top edge sits BELOW the seat (seat parked above the edge). */
  async function armAbove() {
    const probe = makePerchSource();
    // Seat lands at (300, 400); armed top y=412 sits 12px below it, so the seat
    // is parked above the edge.
    const armed = win({ name: "Armed", windowNumber: 42, y: 412 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_drop");
    return { source, invoke, armed };
  }

  it("a seat parked above the armed window's top edge HOLDS across many ticks (#191 regression)", async () => {
    const probe = makePerchSource();
    // seat parked above the edge: catch zone allows up to 0.28*200=56px above.
    // armed top y=412, seat.y=400 → seat 12px ABOVE the edge, still in the U-band.
    const armed = win({ name: "Armed", windowNumber: 42, y: 412 });
    const invoke = vi.fn(async () => [armed]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: probe.renderer,
      invoke,
      getWindow,
      listen,
    });
    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_drop");

    // Armed rect UNCHANGED across many ticks → no displacement → no detach,
    // even though the seat sits strictly above the window's top edge.
    for (let i = 0; i < 8; i++) await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("the armed window moving more than MOVE_TH does not detach the sit", async () => {
    const { invoke, armed } = await armAbove();

    // Window slides down 40px (> MOVE_TH=12) from its arm-time y=412.
    invoke.mockImplementation(async () => [{ ...armed, y: armed.y + 40 }]);
    for (let i = 0; i < 6; i++) await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });

  it("a window above that covers the seat detaches after 2 ticks (covered)", async () => {
    const { invoke, armed } = await armAbove();
    // A window earlier in z-order whose rect contains the live seat (300,400).
    const cover = win({ name: "Cover", windowNumber: 99, y: 360, height: 200 });

    invoke.mockImplementation(async () => [cover, armed]); // cover is ABOVE armed.
    await tick(); // lostStreak = 1 → no exit yet.
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
    await tick(); // lostStreak = 2 → detach.
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("the armed window absent from list_windows detaches on the FIRST tick (gone)", async () => {
    const { invoke } = await armAbove();

    invoke.mockImplementation(async () => [win({ name: "Stranger", windowNumber: 7 })]);
    await tick();
    expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
  });

  it("the armed window jittering less than MOVE_TH HOLDS (jitter tolerated)", async () => {
    const { invoke, armed } = await armAbove();

    // Sub-threshold jitter on both axes (< MOVE_TH=12) → treated as noise.
    invoke.mockImplementation(async () => [{ ...armed, x: armed.x + 8, y: armed.y - 9 }]);
    for (let i = 0; i < 6; i++) await tick();
    expect(pushed.some((e) => e.event_name === "user.window_sit_exit")).toBe(false);
  });
});

describe("window-drop-source — programmatic placement (agent-driven gestures)", () => {
  /**
   * Same geometry as the perch-hit fixture (seat at global (300, 400)), plus the
   * position setter the programmatic path needs.
   */
  function makePlaceWindow(initial = { x: 260, y: 370 }) {
    // Tracks the move like a real window: the placement re-reads the origin it landed on.
    let origin = { ...initial };
    const moveTo = vi.fn(async (x: number, y: number) => {
      origin = { x, y };
    });
    return {
      window: {
        frame: vi.fn(async () => ({ ...origin, width: 400, height: 600 })),
        moveTo,
      },
      moveTo,
    };
  }

  /** Probe shape the renderer hands the producer — nullable, as the real one is. */
  type Probe = { seatPx: { x: number; y: number }; charHpx: number } | null;

  function makeDeps(windows: WindowRect[], pet = makePlaceWindow()) {
    const renderer = {
      getPerchProbe: vi.fn((): Probe => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => windows);
    const { listen } = makeListen();
    return { bus, renderer, invoke, getWindow: () => pet.window, listen };
  }

  it("pushes the same tier1 perch envelope the drag flow pushes, against the new position", async () => {
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes", name: "Todo" })]));

    await source.placeOn({ kind: "sit", app: "Notes" });

    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_drop"]);
    const env = pushed[0];
    expect(env.source).toBe("os_event_watcher");
    expect(env.payload?.app).toBe("Notes");
    expect(env.payload?.window_title).toBe("Todo");
    // edge_local_ypx = target.y - newOrigin.y = 400 - 370 = 30.
    expect(env.payload?.edge_local_ypx).toBeCloseTo(30, 6);
  });

  it("arms the occlusion poll exactly as the drag flow does", async () => {
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })]));

    await source.placeOn({ kind: "sit", app: "Notes" });
    expect(source.armedSit()).toEqual({ windowNumber: 7, origin: "commit", charHpx: 200 });
    pushed.length = 0;
    source.release();

    // A sit-armed source releases through the sit exit.
    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);
  });

  it("places a peek on the requested side edge and arms the peek", async () => {
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })], pet));

    const result = await source.placeOn({ kind: "peek", side: "left" });

    // Desired seat = left edge mid-height (300, 560); delta (0, 160) points.
    expect(pet.moveTo).toHaveBeenCalledWith(260, 530);
    expect(result).toEqual({ ok: true, kind: "peek" });
    const env = pushed.find((e) => e.event_name === "user.peek_drop")!;
    expect(env.payload?.side).toBe("left");
    // edgeLocalXpx = 300 - 520/2 = 40; inset = 0.12 * 200 = 24 → 64.
    expect(env.payload?.target_local_xpx).toBeCloseTo(64, 6);
    pushed.length = 0;
    source.release();
    expect(pushed.map((e) => e.event_name)).toEqual(["user.peek_exit"]);
  });

  it("suppresses the proactive cue for both gestures", async () => {
    const sit = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })]));
    await sit.placeOn({ kind: "sit", app: "Notes" });
    expect(pushed.some((e) => e.event_name.startsWith("proactive."))).toBe(false);

    pushed.length = 0;
    const peek = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })]));
    await peek.placeOn({ kind: "peek", side: "right" });
    expect(pushed.some((e) => e.event_name.startsWith("proactive."))).toBe(false);
  });

  it("reports blocked without moving when a window in front covers the seat point", async () => {
    // Cover sits above the target and contains the desired seat point (560, 400).
    const cover = win({
      ownerName: "Finder",
      name: "Cover",
      windowNumber: 99,
      x: 500,
      y: 350,
      width: 300,
      height: 200,
    });
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([cover, win({ ownerName: "Notes" })], pet));

    const result = await source.placeOn({ kind: "sit", app: "Notes" });

    expect(result).toEqual({ ok: false, reason: "blocked" });
    expect(pet.moveTo).not.toHaveBeenCalled();
    expect(pushed).toHaveLength(0);
  });

  it("skips a covered window of the app and sits on the next one back", async () => {
    // Stage Manager: a system overlay in front covers the app's thumbnail, while the
    // real full-size window further back has a perfectly free top edge.
    const overlay = win({
      ownerName: "Window Server",
      name: "Gesture Blocking Overlay",
      windowNumber: 1,
      x: 0,
      y: 0,
      width: 400,
      height: 300,
    });
    const thumbnail = win({
      ownerName: "Termius",
      name: "Termius Thumbnail",
      windowNumber: 2,
      x: 100,
      y: 100,
      width: 200,
      height: 150,
    });
    const real = win({
      ownerName: "Termius",
      name: "Termius",
      windowNumber: 3,
      x: 600,
      y: 500,
      width: 800,
      height: 600,
    });
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([overlay, thumbnail, real], pet));

    const result = await source.placeOn({ kind: "sit", app: "Termius" });

    expect(result).toEqual({ ok: true, kind: "sit" });
    // Seat goes to the real window's top-edge center (1000, 500), not the thumbnail's.
    expect(pet.moveTo).toHaveBeenCalledWith(960, 470);
    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    expect(env.payload?.window_title).toBe("Termius");
    expect(env.payload?.edge_local_ypx).toBeCloseTo(30, 6);
  });

  it("reports not_found when the named window has gone by the time the placed sit lands", async () => {
    const pet = makePlaceWindow();
    let stack = [win({ ownerName: "Notes" })];
    const source = createWindowDropSource({
      ...makeDeps([], pet),
      invoke: vi.fn(async () => stack),
      sitDown: async () => {
        stack = [];
        return "done";
      },
    });

    const result = await source.placeOn({ kind: "sit", app: "Notes" });

    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);
    expect(source.armedSit()).toBeNull();
  });

  it("reports interrupted, having pushed nothing, when the placed sit-down is lost", async () => {
    const pet = makePlaceWindow();
    const source = createWindowDropSource({
      ...makeDeps([win({ ownerName: "Notes" })], pet),
      sitDown: async () => "lost",
    });

    const result = await source.placeOn({ kind: "sit", app: "Notes" });

    expect(result).toEqual({ ok: false, reason: "interrupted" });
    expect(pet.moveTo).toHaveBeenCalledWith(520, 370);
    expect(pushed).toEqual([]);
    expect(source.armedSit()).toBeNull();
  });

  it("reports blocked only when every window of the app is covered", async () => {
    const overlay = win({
      ownerName: "Window Server",
      name: "Gesture Blocking Overlay",
      windowNumber: 1,
      x: 0,
      y: 0,
      width: 2000,
      height: 2000,
    });
    const thumbnail = win({
      ownerName: "Termius",
      name: "Termius Thumbnail",
      windowNumber: 2,
      x: 100,
      y: 100,
      width: 200,
      height: 150,
    });
    const real = win({
      ownerName: "Termius",
      name: "Termius",
      windowNumber: 3,
      x: 600,
      y: 500,
      width: 800,
      height: 600,
    });
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([overlay, thumbnail, real], pet));

    const result = await source.placeOn({ kind: "sit", app: "Termius" });

    expect(result).toEqual({ ok: false, reason: "blocked" });
    expect(pet.moveTo).not.toHaveBeenCalled();
    expect(pushed).toHaveLength(0);
  });

  it("prefers an exact app-name match over a partial one, front-to-back", async () => {
    const partial = win({ ownerName: "Notes Helper", name: "Helper", windowNumber: 1 });
    const exact = win({ ownerName: "Notes", name: "Real Notes", windowNumber: 2, x: 600, y: 500 });
    const source = createWindowDropSource(makeDeps([partial, exact]));

    await source.placeOn({ kind: "sit", app: "Notes" });

    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    expect(env.payload?.window_title).toBe("Real Notes");
  });

  it("reports not_found without moving when no window carries the app name", async () => {
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })], pet));

    const result = await source.placeOn({ kind: "sit", app: "Xcode" });

    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(pet.moveTo).not.toHaveBeenCalled();
    expect(pushed).toHaveLength(0);
  });

  it("takes the frontmost window carrying the app name (front-to-back order)", async () => {
    const front = win({ ownerName: "Notes", name: "Front", windowNumber: 1, y: 400 });
    const back = win({ ownerName: "Notes", name: "Back", windowNumber: 2, y: 440 });
    const source = createWindowDropSource(makeDeps([front, back]));

    await source.placeOn({ kind: "sit", app: "Notes" });

    expect(pushed[0].payload?.window_title).toBe("Front");
  });

  it("peeks around the frontmost window", async () => {
    const front = win({ ownerName: "Notes", name: "Front", windowNumber: 1 });
    const back = win({ ownerName: "Safari", name: "Back", windowNumber: 2 });
    const source = createWindowDropSource(makeDeps([front, back]));

    await source.placeOn({ kind: "peek", side: "right" });

    const env = pushed.find((e) => e.event_name === "user.peek_drop")!;
    expect(env.payload?.window_title).toBe("Front");
  });

  it("commits against where the window actually landed, not where it was asked to go", async () => {
    // The window manager clamps the move (menu bar / screen bounds).
    let origin = { x: 520, y: 740 };
    const moveTo = vi.fn(async (x: number, y: number) => {
      origin = { x, y: Math.min(y, 350) };
    });
    const pet = {
      window: {
        frame: vi.fn(async () => ({ ...origin, width: 400, height: 600 })),
        moveTo,
      },
      moveTo,
    };
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })], pet));

    await source.placeOn({ kind: "sit", app: "Notes" });

    expect(moveTo).toHaveBeenCalledWith(520, 370);
    // Clamped to y=350 → edge_local_ypx = 400 - 350 = 50, not the requested 30.
    const env = pushed.find((e) => e.event_name === "user.window_sit_drop")!;
    expect(env.payload?.edge_local_ypx).toBeCloseTo(50, 6);
  });

  it("aborts before pushing or arming when the caller signals mid-place", async () => {
    const pet = makePlaceWindow();
    const source = createWindowDropSource(makeDeps([win({ ownerName: "Notes" })], pet));

    const result = await source.placeOn({ kind: "sit", app: "Notes" }, { shouldAbort: () => true });

    expect(result).toEqual({ ok: false, reason: "interrupted" });
    // The move already happened, but no envelope and no arming followed it.
    expect(pet.moveTo).toHaveBeenCalled();
    expect(pushed).toHaveLength(0);
    pushed.length = 0;
    source.release();
    expect(pushed).toEqual([]);
  });
});

describe("window-drop-source — perch targets + release", () => {
  it("exposes the tracked candidate windows and the peek edges", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => [win({ name: "Notes", ownerName: "Notes" })]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    const targets = await source.perchTargets();

    expect(invoke).toHaveBeenCalledWith("list_windows");
    expect(targets).toEqual({
      windows: [
        {
          app: "Notes",
          title: "Notes",
          rect: { x: 300, y: 400, width: 520, height: 320 },
        },
      ],
      edges: ["left", "right"],
    });
  });

  it("release pushes nothing when nothing is armed", () => {
    const renderer = {
      getPerchProbe: vi.fn(() => null),
      isPerched: vi.fn(() => false),
    };
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen } = makeListen();

    const source = createWindowDropSource({ bus, renderer, invoke, getWindow, listen });
    source.release();

    expect(pushed).toEqual([]);
  });
});

describe("window-drop-source — drag miss", () => {
  it("reports the miss when a release lands the seat over no window", async () => {
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
      isPerched: vi.fn(() => true),
    };
    const invoke = vi.fn(async () => [win({ x: 5000, y: 5000 })]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      onDragMiss,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(onDragMiss).toHaveBeenCalledTimes(1);
  });

  it("reports the miss when the release has no perch probe to place", async () => {
    const renderer = { getPerchProbe: vi.fn(() => null), isPerched: vi.fn(() => true) };
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 0, y: 0 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => null,
      invoke,
      getWindow,
      listen,
      onDragMiss,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(onDragMiss).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the release lands a sit", async () => {
    const { renderer } = makePerchSource();
    const invoke = vi.fn(async () => [win()]);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      onDragMiss,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(pushed.some((e) => e.event_name === "user.window_sit_drop")).toBe(true);
    expect(onDragMiss).not.toHaveBeenCalled();
  });

  it("stays quiet when a programmatic placement finds no target", async () => {
    const { renderer } = makePerchSource();
    const invoke = vi.fn(async () => [win({ ownerName: "Notes" })]);
    const getWindow = () => ({
      frame: vi.fn(async () => ({ x: 260, y: 370, width: 400, height: 600 })),
      moveTo: vi.fn(async () => {}),
    });
    const { listen } = makeListen();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow,
      listen,
      onDragMiss,
    });
    const result = await source.placeOn({ kind: "sit", app: "Xcode" });

    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(onDragMiss).not.toHaveBeenCalled();
  });

  it("stays quiet when the occlusion poll loses the armed window", async () => {
    vi.useFakeTimers();
    try {
      const { renderer } = makePerchSource();
      const armed = win({ name: "Armed", windowNumber: 42 });
      const invoke = vi.fn(async () => [armed]);
      const getWindow = () => makeWindow({ x: 260, y: 370 });
      const { listen, fire } = makeListen();
      const onDragMiss = vi.fn();

      const source = createWindowDropSource({
        bus,
        renderer,
        invoke,
        getWindow,
        listen,
        onDragMiss,
      });
      await source.start();
      fire("main");
      await settleRelease();
      onDragMiss.mockClear();

      invoke.mockImplementation(async () => [win({ name: "Stranger", windowNumber: 7 })]);
      await tick();

      expect(pushed.filter((e) => e.event_name === "user.window_sit_exit")).toHaveLength(1);
      expect(onDragMiss).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("window-drop-source — adoptSit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("routes the sit lifecycle through the composed source", async () => {
    const { renderer } = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow: () => makeWindow({ x: 260, y: 370 }),
      listen: makeListen().listen,
    });
    const seat = { windowNumber: 42, origin: "adopt", charHpx: 200 } as const;

    source.adoptSit(42, { x: armed.x, y: armed.y }, 200, "adopt");
    expect(source.armedSit()).toEqual(seat);

    expect(source.suspendSit()).toEqual({ ...seat, rect: { x: 300, y: 400 } });
    expect(renderer.setPerchTarget).toHaveBeenLastCalledWith(null);
    invoke.mockClear();
    await tick();
    expect(invoke).not.toHaveBeenCalled();

    source.resumeSit(420);
    expect(renderer.setPerchTarget).toHaveBeenLastCalledWith({ edgeLocalYpx: 420 });
    await tick();
    expect(invoke).toHaveBeenCalled();

    source.suspendSit();
    source.abandonSit();
    renderer.setPerchTarget.mockClear();
    source.resumeSit(420);
    expect(renderer.setPerchTarget).not.toHaveBeenCalled();
    expect(source.armedSit()).toBeNull();

    source.adoptSit(42, { x: armed.x, y: armed.y }, 200, "adopt");
    source.release();
    expect(pushed.map((e) => e.event_name)).toEqual(["user.window_sit_exit"]);
    expect(source.armedSit()).toBeNull();
  });

  it("names no armed sit before anything is armed, or while a peek holds", async () => {
    const { renderer } = makePerchSource();
    let origin = { x: 260, y: 370 };
    const source = createWindowDropSource({
      bus,
      renderer,
      invoke: vi.fn(async () => [win({ ownerName: "Notes" })]),
      getWindow: () => ({
        frame: async () => ({ ...origin, width: 400, height: 600 }),
        moveTo: async (x: number, y: number) => {
          origin = { x, y };
        },
      }),
      listen: makeListen().listen,
      peekActive: () => true,
    });
    expect(source.armedSit()).toBeNull();

    expect(await source.placeOn({ kind: "peek", side: "left" })).toEqual({
      ok: true,
      kind: "peek",
    });
    expect(source.armedSit()).toBeNull();
  });
});

// ── Host loss → fall ────────────────────────────────────────────────────────
//
// An armed sit that loses its host leaves the character standing in mid-air, so
// the loss publishes today's exit, drops the renderer's perch pin, and then hands
// the body to the faller. The pin has to go first: the dispatcher's own clear
// arrives a pump later, and the perch hold would swallow the falling clip until
// then. The peek is unchanged, and a deliberate release() never falls.
describe("window-drop-source — host loss fall", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Arm a sit through a real drop, recording exits, the pin clear and the fall in one order. */
  async function armSit() {
    const probe = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42, y: 412 });
    const invoke = vi.fn(async () => [armed]);
    const { listen, fire } = makeListen();
    const order: string[] = [];
    probe.renderer.setPerchTarget.mockImplementation((target) => {
      order.push(target === null ? "unpin" : "pin");
    });
    const onSitLost = vi.fn(() => {
      order.push("fall");
    });
    const source = createWindowDropSource({
      bus: {
        push(env) {
          order.push(env.event_name);
          return bus.push(env);
        },
        pop: () => null,
        snapshot: () => [],
      },
      renderer: probe.renderer,
      invoke,
      getWindow: () => makeWindow({ x: 260, y: 370 }),
      listen,
      onSitLost,
    });
    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.window_sit_drop");
    order.length = 0;
    return { source, invoke, armed, onSitLost, order };
  }

  it("falls after the exit when the host is gone", async () => {
    const { invoke, onSitLost, order } = await armSit();

    invoke.mockImplementation(async () => []);
    await tick();

    expect(order).toEqual(["user.window_sit_exit", "unpin", "fall"]);
    expect(onSitLost).toHaveBeenCalledTimes(1);
  });

  it("falls after the exit when a moved host ends up covered", async () => {
    const { invoke, armed, onSitLost, order } = await armSit();
    const cover = win({ name: "Cover", windowNumber: 99, y: 360, height: 200 });

    invoke.mockImplementation(async () => [cover, { ...armed, y: armed.y + 40 }]);
    await tick();
    expect(onSitLost).not.toHaveBeenCalled();
    await tick();

    expect(order).toEqual(["user.window_sit_exit", "unpin", "fall"]);
    expect(onSitLost).toHaveBeenCalledTimes(1);
  });

  it("falls after the exit when a window in front covers the seat", async () => {
    const { invoke, armed, onSitLost, order } = await armSit();
    const cover = win({ name: "Cover", windowNumber: 99, y: 360, height: 200 });

    invoke.mockImplementation(async () => [cover, armed]);
    await tick();
    expect(onSitLost).not.toHaveBeenCalled();
    await tick();

    expect(order).toEqual(["user.window_sit_exit", "unpin", "fall"]);
    expect(onSitLost).toHaveBeenCalledTimes(1);
  });

  it("falls on an adopted sit the same as on a committed one", async () => {
    const { renderer } = makePerchSource();
    const armed = win({ name: "Armed", windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const onSitLost = vi.fn();
    const source = createWindowDropSource({
      bus,
      renderer,
      invoke,
      getWindow: () => makeWindow({ x: 260, y: 370 }),
      listen: makeListen().listen,
      onSitLost,
    });
    source.adoptSit(42, { x: armed.x, y: armed.y }, 200, "adopt");

    invoke.mockImplementation(async () => []);
    await tick();

    expect(pushed.map((event) => event.event_name)).toEqual(["user.window_sit_exit"]);
    expect(renderer.setPerchTarget).toHaveBeenCalledWith(null);
    expect(onSitLost).toHaveBeenCalledTimes(1);
  });

  it("does not fall when a peek loses its window", async () => {
    const state = { active: true };
    const renderer = {
      getPerchProbe: vi.fn(() => ({ seatPx: { x: 300, y: 300 }, charHpx: 200 })),
      isPerched: vi.fn(() => false),
      setPerchTarget: vi.fn(),
    };
    const armed = win({ x: 300, y: 100, width: 520, height: 500, windowNumber: 42 });
    const invoke = vi.fn(async () => [armed]);
    const { listen, fire } = makeListen();
    const onSitLost = vi.fn();
    const source = createWindowDropSource({
      bus,
      renderer,
      footprint: async () => makeFootprint({ x: 0, y: 0 }, { seatPx: { x: 300, y: 300 } }),
      invoke,
      getWindow: () => makeWindow({ x: 0, y: 0 }),
      listen,
      peekActive: () => state.active,
      onSitLost,
    });
    await source.start();
    fire("main");
    await settleRelease();
    expect(pushed.at(-1)?.event_name).toBe("user.peek_drop");

    invoke.mockImplementation(async () => []);
    await tick();

    expect(pushed.filter((event) => event.event_name === "user.peek_exit")).toHaveLength(1);
    expect(renderer.setPerchTarget).not.toHaveBeenCalled();
    expect(onSitLost).not.toHaveBeenCalled();
  });

  it("does not fall or drop the pin on a deliberate release", async () => {
    const { source, onSitLost, order } = await armSit();

    source.release();

    // The climber calls release() on purpose when it leaves a sit to descend.
    expect(order).toEqual(["user.window_sit_exit"]);
    expect(onSitLost).not.toHaveBeenCalled();
  });
});

describe("window-drop-source — geometry save gating", () => {
  const idleRenderer = {
    getPerchProbe: vi.fn(() => ({ seatPx: { x: 40, y: 30 }, charHpx: 200 })),
    isPerched: vi.fn(() => false),
  };

  it("awaits onReleased before onDragMiss, and only the dragged window saves", async () => {
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const order: string[] = [];
    const onReleased = vi.fn(async () => {
      order.push("released");
    });
    const onDragMiss = vi.fn(async () => {
      order.push("miss");
    });

    const source = createWindowDropSource({
      bus,
      renderer: idleRenderer,
      invoke,
      getWindow,
      listen,
      onReleased,
      onDragMiss,
      wasDragging: () => true,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(order).toEqual(["released", "miss"]);
  });

  it("lets the dragged window take its own size back before the drop settles and saves", async () => {
    const order: string[] = [];
    const { listen, fire } = makeListen();
    const source = createWindowDropSource({
      bus,
      renderer: {
        ...idleRenderer,
        getPerchProbe: () => {
          order.push("settle");
          return null;
        },
      },
      footprint: async () => {
        order.push("settle");
        return null;
      },
      invoke: vi.fn(async () => []),
      getWindow: () => makeWindow({ x: 260, y: 370 }),
      listen,
      onDropped: async () => {
        await Promise.resolve();
        order.push("dropped");
      },
      onReleased: async () => {
        order.push("released");
      },
      wasDragging: () => true,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(order).toEqual(["dropped", "settle", "released"]);
  });

  it("settles nothing on the release of the threads window's drag", async () => {
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const onReleased = vi.fn();
    const onDragMiss = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer: idleRenderer,
      invoke,
      getWindow,
      listen,
      onReleased,
      onDragMiss,
      wasDragging: () => true,
    });
    await source.start();
    fire("threads");
    await settleRelease();

    expect(invoke).not.toHaveBeenCalled();
    expect(onReleased).not.toHaveBeenCalled();
    expect(onDragMiss).not.toHaveBeenCalled();
  });

  it("does not save when this window was not dragging", async () => {
    const invoke = vi.fn(async () => []);
    const getWindow = () => makeWindow({ x: 260, y: 370 });
    const { listen, fire } = makeListen();
    const onReleased = vi.fn();

    const source = createWindowDropSource({
      bus,
      renderer: idleRenderer,
      invoke,
      getWindow,
      listen,
      onReleased,
      wasDragging: () => false,
    });
    await source.start();
    fire("main");
    await settleRelease();

    expect(onReleased).not.toHaveBeenCalled();
  });
});
