/**
 * avatar-executor.test.ts — the webview end of the avatar RPC bridge.
 *
 * The executor answers queries from live client state and forwards movement verbs to
 * the perch source's programmatic placement. It carries no judgment: it never decides
 * where to go, it moves where it is told and reports what happened.
 *
 * Only the OS seams (Tauri window, monitors) and the placement call are faked; the
 * placement geometry itself is covered in window-drop/window-drop-source.test.ts.
 */

import { describe, expect, it, vi } from "vitest";
import type { Posture } from "../../../contract";
import type {
  PerchTargets,
  PlacementOptions,
  PlacementRequest,
  PlacementResult,
} from "../../window/geometry/perch";
import { type AvatarExecutorDeps, createAvatarExecutor } from "./avatar-executor";
import type { AvatarRpcRequest } from "./avatar-rpc";

const WINDOW_POS = { x: 520, y: 740 };
const WINDOW_SIZE = { width: 400, height: 300 };

/** Both monitors keep a 40px menu bar out of the work area, in screen points. */
const MONITORS = [
  {
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    workArea: { x: 0, y: 40, width: 1000, height: 760 },
    scaleFactor: 1,
  },
  {
    bounds: { x: 1000, y: 0, width: 2000, height: 1000 },
    workArea: { x: 1000, y: 40, width: 2000, height: 960 },
    scaleFactor: 1,
  },
];

/** Canvas-local logical y of the feet anchor — the window bottom hangs 100px below it. */
const FEET_OFFSET_PX = 200;

const TARGETS: PerchTargets = {
  windows: [
    { app: "Notes", title: "Shopping", rect: { x: 1000, y: 600, width: 400, height: 300 } },
    { app: "Safari", title: "Docs", rect: { x: 40, y: 50, width: 300, height: 200 } },
  ],
  edges: ["left", "right"],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function harness(over: Partial<AvatarExecutorDeps> = {}) {
  let handler: ((req: AvatarRpcRequest) => void) | undefined;
  const unsubscribe = vi.fn();
  const responses: Array<{ id: string; result: unknown }> = [];
  const moveTo = vi.fn(async () => {});
  // Parameters declared so the abort-signal test can read the options argument.
  const placeOn = vi.fn(
    async (_request: PlacementRequest, _opts?: PlacementOptions): Promise<PlacementResult> => ({
      ok: true,
      kind: "sit",
    }),
  );
  const release = vi.fn();
  const perchTargets = vi.fn(async () => TARGETS);
  const posture: Posture = { state: "sitting" };
  const noteAvatarMoved = vi.fn();
  const noteAgentMove = vi.fn();
  const onRelocated = vi.fn(async () => {});
  const deps: AvatarExecutorDeps = {
    subscribe: (cb) => {
      handler = cb;
      return unsubscribe;
    },
    respond: (id, result) => {
      responses.push({ id, result });
    },
    perch: { placeOn, perchTargets, release },
    getWindow: () => ({
      frame: async () => ({ ...WINDOW_POS, ...WINDOW_SIZE }),
      moveTo,
    }),
    listMonitors: async () => MONITORS,
    footprint: async () => ({
      feet: { x: WINDOW_POS.x + WINDOW_SIZE.width / 2, y: WINDOW_POS.y + FEET_OFFSET_PX },
      box: {
        x: WINDOW_POS.x,
        y: WINDOW_POS.y,
        width: WINDOW_SIZE.width,
        height: FEET_OFFSET_PX,
      },
      seat: { x: WINDOW_POS.x + WINDOW_SIZE.width / 2, y: WINDOW_POS.y + 100 },
    }),
    floorTolerancePx: () => 24,
    getPosture: () => posture,
    getVrm: () => ({ id: "carlotta", label: "Carlotta" }),
    noteAvatarMoved,
    noteAgentMove,
    onRelocated,
    ...over,
  };

  const executor = createAvatarExecutor(deps);
  executor.start();

  let seq = 0;
  /** Fire one RPC and await the executor's answer. */
  async function call(method: AvatarRpcRequest["method"], params?: unknown): Promise<unknown> {
    const id = `req-${seq++}`;
    handler?.({ id, method, ...(params === undefined ? {} : { params }) });
    for (let i = 0; i < 30 && !responses.some((r) => r.id === id); i++) await Promise.resolve();
    return responses.find((r) => r.id === id)?.result;
  }

  /** Fire one RPC without waiting — for busy / interrupt races. */
  function fire(method: AvatarRpcRequest["method"], params?: unknown): string {
    const id = `req-${seq++}`;
    handler?.({ id, method, ...(params === undefined ? {} : { params }) });
    return id;
  }

  function answerOf(id: string): unknown {
    return responses.find((r) => r.id === id)?.result;
  }

  return {
    executor,
    call,
    fire,
    answerOf,
    responses,
    moveTo,
    placeOn,
    release,
    perchTargets,
    unsubscribe,
    noteAvatarMoved,
    noteAgentMove,
    onRelocated,
  };
}

/** Let the executor's awaits unwind. */
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

describe("avatar-executor — state", () => {
  it("answers with window position, monitor, posture, vrm and the idle moving flag", async () => {
    const h = harness();

    expect(await h.call("state")).toEqual({
      position: { x: 520, y: 740, monitor: 0 },
      posture: { state: "sitting" },
      vrm: { id: "carlotta", label: "Carlotta" },
      moving: false,
    });
  });

  it("finds the monitor her feet stand on when macOS left them a point and a half below its floor", async () => {
    // Monitor 0's floor is y 800; the window origin (-50, 520) is off every monitor (#2423).
    const h = harness({
      getWindow: () => ({
        frame: async () => ({ x: -50, y: 520, width: 200, height: 300 }),
        moveTo: vi.fn(),
      }),
      footprint: async () => ({
        feet: { x: 50, y: 801.7 },
        box: { x: 0, y: 601.7, width: 100, height: 200 },
        seat: { x: 50, y: 700 },
      }),
      floorTolerancePx: () => 24,
    });

    expect(await h.call("state")).toMatchObject({ position: { x: -50, y: 520, monitor: 0 } });
  });

  it("reports standing when the avatar is idle", async () => {
    const h = harness({ getPosture: () => ({ state: "standing" }) });

    expect(await h.call("state")).toMatchObject({ posture: { state: "standing" } });
  });

  it("reports a null monitor when no monitor contains the window", async () => {
    const h = harness({ listMonitors: async () => [] });

    expect(await h.call("state")).toMatchObject({ position: { x: 520, y: 740, monitor: null } });
  });

  it("reports moving while a command is in flight", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    h.fire("command", { action: "sit_on_window", app: "Notes" });
    await flush();

    expect(await h.call("state")).toMatchObject({ moving: true });

    gate.resolve({ ok: true, kind: "sit" });
    await flush();
    expect(await h.call("state")).toMatchObject({ moving: false });
  });
});

describe("avatar-executor — perch targets", () => {
  it("answers with the perch source's tracked candidates", async () => {
    const h = harness();

    expect(await h.call("perch_targets")).toEqual(TARGETS);
    expect(h.perchTargets).toHaveBeenCalled();
  });
});

describe("avatar-executor — sit_on_window", () => {
  it("forwards the named app to the placement and reports ok", async () => {
    const h = harness();

    const result = await h.call("command", { action: "sit_on_window", app: "Notes" });

    expect(h.placeOn).toHaveBeenCalledWith({ kind: "sit", app: "Notes" }, expect.anything());
    expect(result).toEqual({ ok: true });
  });

  it("passes the placement's not_found through", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: false, reason: "not_found" });

    expect(await h.call("command", { action: "sit_on_window", app: "Xcode" })).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(h.onRelocated).toHaveBeenCalledOnce();
  });

  it("passes the placement's blocked through when a window covers the seat", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: false, reason: "blocked" });

    expect(await h.call("command", { action: "sit_on_window", app: "Notes" })).toEqual({
      ok: false,
      reason: "blocked",
    });
    expect(h.onRelocated).toHaveBeenCalledOnce();
  });

  it("passes the placement's unsupported through", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: false, reason: "unsupported" });

    expect(await h.call("command", { action: "sit_on_window", app: "Notes" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });
});

describe("avatar-executor — peek", () => {
  it("forwards the requested side to the placement", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: true, kind: "peek" });

    const result = await h.call("command", { action: "peek", side: "right" });

    expect(h.placeOn).toHaveBeenCalledWith({ kind: "peek", side: "right" }, expect.anything());
    expect(result).toEqual({ ok: true });
  });

  it("passes the placement's not_found through when nothing is on screen", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: false, reason: "not_found" });

    expect(await h.call("command", { action: "peek", side: "left" })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("passes the placement's blocked through when the frontmost window covers her spot", async () => {
    const h = harness();
    h.placeOn.mockResolvedValue({ ok: false, reason: "blocked" });

    expect(await h.call("command", { action: "peek", side: "left" })).toEqual({
      ok: false,
      reason: "blocked",
    });
    expect(h.onRelocated).toHaveBeenCalledOnce();
  });
});

describe("avatar-executor — move_to", () => {
  it("centers the window on the requested monitor", async () => {
    const h = harness();

    const result = await h.call("command", { action: "move_to", spot: "center", monitor: 1 });

    // Monitor 1's work area spans x 1000..3000, y 40..1000; window is 400x300.
    expect(h.moveTo).toHaveBeenCalledWith(1800, 370);
    expect(result).toEqual({ ok: true });
  });

  it("uses the monitor holding the window when none is named", async () => {
    const h = harness();

    await h.call("command", { action: "move_to", spot: "center" });

    // Window origin (520, 740) lies on monitor 0, whose work area is 1000x760 from y 40.
    expect(h.moveTo).toHaveBeenCalledWith(300, 270);
  });

  it("insets the window from the work-area corner for a top spot", async () => {
    const h = harness();

    await h.call("command", { action: "move_to", spot: "top-right", monitor: 0 });

    // 1000-400-24 = 576, work-area top 40+24 = 64.
    expect(h.moveTo).toHaveBeenCalledWith(576, 64);
  });

  it("rests the feet on the work-area floor for a bottom spot", async () => {
    const h = harness();

    await h.call("command", { action: "move_to", spot: "bottom-right", monitor: 0 });

    // Work-area bottom 800 minus the 200px feet offset; the window bottom hangs below the floor.
    expect(h.moveTo).toHaveBeenCalledWith(576, 600);
  });

  it("places a bottom spot by her body box rather than her wider window", async () => {
    const moveTo = vi.fn(async () => {});
    const h = harness({
      getWindow: () => ({
        frame: async () => ({ x: 0, y: 0, width: 400, height: 600 }),
        moveTo,
      }),
      footprint: async () => ({
        feet: { x: 200, y: 420 },
        box: { x: 140, y: 200, width: 120, height: 220 },
        seat: { x: 200, y: 350 },
      }),
    });

    await h.call("command", { action: "move_to", spot: "bottom-right", monitor: 0 });

    // Work-area right 1000 - 24 margin - (140 bodyLeft + 120 bodyWidth) = 716; floor 800 - 420 = 380.
    expect(moveTo).toHaveBeenCalledWith(716, 380);
  });

  it("clamps a bottom spot out of a cut-out stretch and into the nearest floor segment", async () => {
    // The §2 measured layout in screen points: built-in 1728×1117 at scale 2; two 1920×1080
    // displays above it, sharing its floor line at y = 0. Their combined floor segment is cut
    // where the built-in's scale seam sits underneath: [-1042,-400] and [1728,2398], with
    // [-400,1728] the stretch a per-frame move flickers across.
    const BUILTIN = {
      bounds: { x: 0, y: 0, width: 1728, height: 1117 },
      workArea: { x: 0, y: 0, width: 1728, height: 1117 },
      scaleFactor: 2,
    };
    const LEFT_UPPER = {
      bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
      workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    const RIGHT_UPPER = {
      bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
      workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
      scaleFactor: 1,
    };
    const moveTo = vi.fn(async () => {});
    const h = harness({
      listMonitors: async () => [BUILTIN, LEFT_UPPER, RIGHT_UPPER],
      getWindow: () => ({
        frame: async () => ({ x: 0, y: 0, width: 400, height: 600 }),
        moveTo,
      }),
      footprint: async () => ({
        feet: { x: 200, y: 420 },
        box: { x: 0, y: 200, width: 400, height: 220 },
        seat: { x: 200, y: 350 },
      }),
    });

    // bottom-left on the right-upper display: work-area left edge (878 + 24 = 902) sits
    // inside the cut-out, so it resolves to the segment's near end (1728) instead.
    await h.call("command", { action: "move_to", spot: "bottom-left", monitor: 2 });

    expect(moveTo).toHaveBeenCalledWith(1728, -420);
  });

  it("grounds the feet on the target monitor's work area in screen points", async () => {
    const h = harness({
      listMonitors: async () => [{ ...MONITORS[0], scaleFactor: 2 }, MONITORS[1]],
      footprint: async () => ({
        feet: { x: 720, y: 840 },
        box: { x: 520, y: 640, width: 400, height: 200 },
        seat: { x: 720, y: 740 },
      }),
    });

    await h.call("command", { action: "move_to", spot: "bottom-left", monitor: 0 });

    // Work-area bottom 800 points — the monitor's scale factor never divides it.
    expect(h.moveTo).toHaveBeenCalledWith(24, 700);
  });

  it("rounds a fractional origin to whole screen points", async () => {
    const h = harness({
      footprint: async () => ({
        feet: { x: 720, y: 914.67 },
        box: { x: 520, y: 714.67, width: 400, height: 200 },
        seat: { x: 720, y: 814.67 },
      }),
    });

    await h.call("command", { action: "move_to", spot: "bottom-left", monitor: 0 });

    // Work-area bottom 800 minus 174.67 feet offset = 625.33.
    expect(h.moveTo).toHaveBeenCalledWith(24, 625);
  });

  it("keeps the origin in the target monitor's screen points when the window sits on another display", async () => {
    const moveTo = vi.fn(async () => {});
    const h = harness({
      getWindow: () => ({
        frame: async () => ({ x: 1500, y: -600, width: 400, height: 600 }),
        moveTo,
      }),
      footprint: async () => ({
        feet: { x: 1700, y: -400 },
        box: { x: 1500, y: -600, width: 400, height: 200 },
        seat: { x: 1700, y: -500 },
      }),
    });

    await h.call("command", { action: "move_to", spot: "bottom-left", monitor: 0 });

    // Target monitor 0: work-area floor 800 minus the 200px feet offset. The window's own
    // frame is already in screen points and never rescales this spot's math.
    expect(moveTo).toHaveBeenCalledWith(24, 600);
  });

  it("centers the window using its screen-point size", async () => {
    const moveTo = vi.fn(async () => {});
    const h = harness({
      getWindow: () => ({
        frame: async () => ({ x: 1500, y: -600, width: 200, height: 150 }),
        moveTo,
      }),
      listMonitors: async () => [{ ...MONITORS[0], scaleFactor: 2 }, MONITORS[1]],
    });

    await h.call("command", { action: "move_to", spot: "center", monitor: 0 });

    // Monitor 0's work area spans 1000×760 from y 40; a 200×150 window centers at
    // 0 + (1000-200)/2 = 400, 40 + (760-150)/2 = 345.
    expect(moveTo).toHaveBeenCalledWith(400, 345);
  });

  it("drops the window box on the work-area bottom when the feet are unmeasurable", async () => {
    const h = harness({ footprint: async () => null });

    await h.call("command", { action: "move_to", spot: "bottom-left", monitor: 0 });

    // 800 - 300 = 500.
    expect(h.moveTo).toHaveBeenCalledWith(24, 500);
  });

  it("releases any perch before moving", async () => {
    const h = harness();

    await h.call("command", { action: "move_to", spot: "top-left", monitor: 0 });

    expect(h.release).toHaveBeenCalled();
    expect(h.moveTo).toHaveBeenCalledWith(24, 64);
  });

  it("reports not_found for a monitor index out of range", async () => {
    const h = harness();

    expect(await h.call("command", { action: "move_to", spot: "center", monitor: 7 })).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(h.moveTo).not.toHaveBeenCalled();
    expect(h.onRelocated).toHaveBeenCalledOnce();
  });

  it("reports unsupported when no monitor is enumerable", async () => {
    const h = harness({ listMonitors: async () => [] });

    expect(await h.call("command", { action: "move_to", spot: "center" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("reports unsupported when the window cannot be read", async () => {
    const h = harness({
      getWindow: () => ({
        frame: async () => {
          throw new Error("no window");
        },
        moveTo: vi.fn(async () => {}),
      }),
    });

    expect(await h.call("command", { action: "move_to", spot: "center" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("notes the avatar moved once a move_to succeeds", async () => {
    const h = harness();

    const result = await h.call("command", { action: "move_to", spot: "center" });

    expect(result).toEqual({ ok: true });
    expect(h.noteAvatarMoved).toHaveBeenCalledTimes(1);
  });

  it("starts the relocate fall once the window has moved and answers without awaiting it", async () => {
    const order: string[] = [];
    const fall = deferred<void>();
    const h = harness();
    h.moveTo.mockImplementation(async () => {
      order.push("moveTo");
    });
    h.onRelocated.mockImplementation(() => {
      order.push("onRelocated");
      return fall.promise;
    });

    const result = await h.call("command", { action: "move_to", spot: "center" });

    // The answer leaves the fall running — the same way a drag miss does not await it.
    expect(result).toEqual({ ok: true });
    expect(h.onRelocated).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["moveTo", "onRelocated"]);
  });

  it("does not start the relocate fall when the move is interrupted before the window moves", async () => {
    const { promise, resolve } = deferred<void>();
    const h = harness({ noteAgentMove: vi.fn(() => promise) });

    const id = h.fire("command", { action: "move_to", spot: "center" });
    await flush();
    h.executor.noteUserDrag();
    resolve();
    await flush();

    expect(h.answerOf(id)).toEqual({ ok: false, reason: "interrupted" });
    expect(h.moveTo).not.toHaveBeenCalled();
    expect(h.onRelocated).not.toHaveBeenCalled();
  });

  it("waits for noteAgentMove to settle before move_to reads the window", async () => {
    const { promise, resolve } = deferred<void>();
    const h = harness({ noteAgentMove: vi.fn(() => promise) });

    const id = h.fire("command", { action: "move_to", spot: "center" });
    await flush();
    expect(h.moveTo).not.toHaveBeenCalled();
    expect(h.answerOf(id)).toBeUndefined();

    resolve();
    await flush();

    expect(h.moveTo).toHaveBeenCalled();
    expect(h.answerOf(id)).toEqual({ ok: true });
  });

  it.each([
    ["sit_on_window", { action: "sit_on_window", app: "Notes" }],
    ["peek", { action: "peek", side: "left" }],
  ])("waits for noteAgentMove to settle before %s places the window", async (_label, params) => {
    const { promise, resolve } = deferred<void>();
    const h = harness({ noteAgentMove: vi.fn(() => promise) });

    const id = h.fire("command", params);
    await flush();
    expect(h.placeOn).not.toHaveBeenCalled();
    expect(h.answerOf(id)).toBeUndefined();

    resolve();
    await flush();

    expect(h.placeOn).toHaveBeenCalled();
    expect(h.answerOf(id)).toEqual({ ok: true });
  });

  it.each([
    ["move_to", { action: "move_to", spot: "center" }],
    ["sit_on_window", { action: "sit_on_window", app: "Notes" }],
    ["peek", { action: "peek", side: "left" }],
    ["stand", { action: "stand" }],
  ])("preempts ambient motion before running %s", async (_label, params) => {
    const h = harness();

    await h.call("command", params);

    expect(h.noteAgentMove).toHaveBeenCalledTimes(1);
  });

  it("does not preempt ambient motion for a malformed command", async () => {
    const h = harness();

    await h.call("command", { action: "nope" });

    expect(h.noteAgentMove).not.toHaveBeenCalled();
  });

  it("does not note the move when the monitor index is out of range", async () => {
    const h = harness();

    await h.call("command", { action: "move_to", spot: "center", monitor: 7 });

    expect(h.noteAvatarMoved).not.toHaveBeenCalled();
  });

  it("does not note the move when no monitor is enumerable", async () => {
    const h = harness({ listMonitors: async () => [] });

    await h.call("command", { action: "move_to", spot: "center" });

    expect(h.noteAvatarMoved).not.toHaveBeenCalled();
  });

  it("reports interrupted and does not note the move when a drag starts right after the position is set", async () => {
    const gate = deferred<void>();
    const h = harness({
      getWindow: () => ({
        frame: async () => ({ ...WINDOW_POS, ...WINDOW_SIZE }),
        moveTo: () => gate.promise,
      }),
    });

    const id = h.fire("command", { action: "move_to", spot: "center" });
    await flush();
    h.executor.noteUserDrag();
    gate.resolve();
    await flush();

    expect(h.release).toHaveBeenCalled();
    expect(h.answerOf(id)).toEqual({ ok: false, reason: "interrupted" });
    expect(h.noteAvatarMoved).not.toHaveBeenCalled();
    expect(h.onRelocated).not.toHaveBeenCalled();
  });
});

describe("avatar-executor — stand", () => {
  it("releases the perch and reports ok", async () => {
    const h = harness();

    expect(await h.call("command", { action: "stand" })).toEqual({ ok: true });
    expect(h.release).toHaveBeenCalledOnce();
  });

  it("drops her from where she stands, so a stand that cut a climb short leaves her on a floor", async () => {
    const h = harness();
    const order: string[] = [];
    h.release.mockImplementation(() => order.push("release"));
    h.onRelocated.mockImplementation(async () => {
      order.push("onRelocated");
    });

    expect(await h.call("command", { action: "stand" })).toEqual({ ok: true });
    expect(order).toEqual(["release", "onRelocated"]);
  });
});

describe("avatar-executor — concurrency and interruption", () => {
  it("rejects a second command while one is running", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    h.fire("command", { action: "sit_on_window", app: "Notes" });
    await flush();
    const second = await h.call("command", { action: "stand" });

    expect(second).toEqual({ ok: false, reason: "busy" });
    gate.resolve({ ok: true, kind: "sit" });
    await flush();
  });

  it("aborts the running command with interrupted when the user drags", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    const id = h.fire("command", { action: "sit_on_window", app: "Notes" });
    await flush();
    h.executor.noteUserDrag();
    gate.resolve({ ok: true, kind: "sit" });
    await flush();

    expect(h.answerOf(id)).toEqual({ ok: false, reason: "interrupted" });
  });

  it("leaves her to the drag when a command fails after the user took over", async () => {
    const gate = deferred<void>();
    const h = harness({ noteAgentMove: vi.fn(() => gate.promise) });

    const id = h.fire("command", { action: "move_to", spot: "center", monitor: 99 });
    await flush();
    h.executor.noteUserDrag();
    gate.resolve();
    await flush();

    expect(h.answerOf(id)).toEqual({ ok: false, reason: "not_found" });
    expect(h.onRelocated).not.toHaveBeenCalled();
  });

  it("refuses a command that arrives while the user is already dragging", async () => {
    const h = harness();
    h.executor.noteUserDrag();

    expect(await h.call("command", { action: "sit_on_window", app: "Notes" })).toEqual({
      ok: false,
      reason: "interrupted",
    });
    expect(h.placeOn).not.toHaveBeenCalled();
  });

  it("accepts commands again once the drag ends", async () => {
    const h = harness();
    h.executor.noteUserDrag();
    h.executor.noteUserDragEnd();

    expect(await h.call("command", { action: "sit_on_window", app: "Notes" })).toEqual({
      ok: true,
    });
    expect(h.placeOn).toHaveBeenCalled();
  });

  it("hands the placement an abort signal that follows the drag state", async () => {
    const h = harness();

    await h.call("command", { action: "sit_on_window", app: "Notes" });

    const opts = h.placeOn.mock.calls[0][1];
    expect(opts?.shouldAbort?.()).toBe(false);
    h.executor.noteUserDrag();
    expect(opts?.shouldAbort?.()).toBe(true);
  });

  it("reports busy while a command runs or the user drags, free otherwise", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });
    expect(h.executor.isBusy()).toBe(false);

    h.fire("command", { action: "sit_on_window", app: "Notes" });
    await flush();
    expect(h.executor.isBusy()).toBe(true);
    gate.resolve({ ok: true, kind: "sit" });
    await flush();
    expect(h.executor.isBusy()).toBe(false);

    h.executor.noteUserDrag();
    expect(h.executor.isBusy()).toBe(true);
    h.executor.noteUserDragEnd();
    expect(h.executor.isBusy()).toBe(false);
  });

  it("clears moving after a command throws, so the next one is not refused as busy", async () => {
    const h = harness({
      perch: {
        placeOn: vi.fn(async () => {
          throw new Error("placement exploded");
        }),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    expect(await h.call("command", { action: "sit_on_window", app: "Notes" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(h.onRelocated).toHaveBeenCalledTimes(1);
    expect(await h.call("command", { action: "stand" })).toEqual({ ok: true });
  });

  it("accepts a new command once the previous one finished", async () => {
    const h = harness();

    await h.call("command", { action: "sit_on_window", app: "Notes" });

    expect(await h.call("command", { action: "stand" })).toEqual({ ok: true });
  });

  it("answers queries while a command is running", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    h.fire("command", { action: "sit_on_window", app: "Notes" });
    await flush();

    expect(await h.call("perch_targets")).toEqual(TARGETS);
    gate.resolve({ ok: true, kind: "sit" });
    await flush();
  });
});

describe("avatar-executor — malformed input and lifecycle", () => {
  it.each([
    "relations_get",
    "teleport",
  ])("leaves %s unanswered for the subscriber that owns it", async (method) => {
    const h = harness();
    h.fire(method as never);
    await flush();

    expect(h.responses).toEqual([]);
  });

  it("reports unsupported for a malformed command payload", async () => {
    const h = harness();

    expect(await h.call("command", { action: "sit_on_window" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(h.placeOn).not.toHaveBeenCalled();
  });

  it("reports unsupported for an empty app name instead of matching everything", async () => {
    const h = harness();

    expect(await h.call("command", { action: "sit_on_window", app: "" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(h.placeOn).not.toHaveBeenCalled();
  });

  it("reports unsupported for a whitespace-only app name", async () => {
    const h = harness();

    expect(await h.call("command", { action: "sit_on_window", app: "   " })).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(h.placeOn).not.toHaveBeenCalled();
  });

  it("trims a padded app name before placing", async () => {
    const h = harness();

    await h.call("command", { action: "sit_on_window", app: "  Notes  " });

    expect(h.placeOn).toHaveBeenCalledWith({ kind: "sit", app: "Notes" }, expect.anything());
  });

  it("still answers state with a null position when the window is unreadable", async () => {
    const h = harness({
      getWindow: () => ({
        frame: async () => {
          throw new Error("no window");
        },
        moveTo: vi.fn(async () => {}),
      }),
    });

    expect(await h.call("state")).toMatchObject({ position: null, moving: false });
  });

  it("stop unsubscribes from the channel", () => {
    const h = harness();

    h.executor.stop();

    expect(h.unsubscribe).toHaveBeenCalledOnce();
  });
});

describe("avatar-executor — public entry", () => {
  it("command() runs the same flow the RPC command takes", async () => {
    const h = harness();

    await expect(h.executor.command({ action: "move_to", spot: "center" })).resolves.toEqual({
      ok: true,
    });
    expect(h.moveTo).toHaveBeenCalledOnce();
  });

  it("command() names the absent required field and the RPC path keeps answering unsupported", async () => {
    const h = harness();

    await expect(h.executor.command({ action: "sit_on_window" })).resolves.toEqual({
      error: "missing field app",
    });
    await expect(h.call("command", { action: "sit_on_window" })).resolves.toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("command() names an app, side or spot that is present but invalid, and one that is absent", async () => {
    const h = harness();

    await expect(h.executor.command({ action: "sit_on_window", app: 7 })).resolves.toEqual({
      error: "invalid field app",
    });
    await expect(h.executor.command({ action: "sit_on_window", app: "  " })).resolves.toEqual({
      error: "missing field app",
    });
    await expect(h.executor.command({ action: "peek", side: "up" })).resolves.toEqual({
      error: "invalid field side",
    });
    await expect(h.executor.command({ action: "peek" })).resolves.toEqual({
      error: "missing field side",
    });
    await expect(h.executor.command({ action: "move_to", spot: "middle" })).resolves.toEqual({
      error: "invalid field spot",
    });
    await expect(h.executor.command({ action: "move_to" })).resolves.toEqual({
      error: "missing field spot",
    });
  });

  it("command() hands the failure words through and refuses while a command runs", async () => {
    const gate = deferred<PlacementResult>();
    const h = harness({
      perch: {
        placeOn: vi.fn(() => gate.promise),
        perchTargets: async () => TARGETS,
        release: vi.fn(),
      },
    });

    void h.executor.command({ action: "sit_on_window", app: "Notes" });
    await flush();
    await expect(h.executor.command({ action: "stand" })).resolves.toEqual({
      ok: false,
      reason: "busy",
    });
    gate.resolve({ ok: false, reason: "not_found" });
    await flush();
    await expect(h.executor.command({ action: "stand" })).resolves.toEqual({ ok: true });
  });

  it("command() answers unsupported for a command nothing parses", async () => {
    const h = harness();

    await expect(h.executor.command({ action: "fly" })).resolves.toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  it("state() and perchTargets() answer what the RPC queries answer", async () => {
    const h = harness();

    await expect(h.executor.state()).resolves.toEqual(await h.call("state"));
    await expect(h.executor.perchTargets()).resolves.toEqual(TARGETS);
  });
});
