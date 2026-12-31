// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAMERA_ORBIT_SENSITIVITY } from "../../settings/avatar/camera-settings";

// Tauri is the only boundary faked here; window-drag and the gesture detectors run for real.
const env = vi.hoisted(() => ({
  invoke: vi.fn<typeof import("@tauri-apps/api/core").invoke>(),
  listen: vi.fn<typeof import("@tauri-apps/api/event").listen>(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: env.invoke,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: env.listen }));

import { createPatGesture, wireStageGestures } from "./wire-gestures";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function pointer(
  type: string,
  init: {
    x?: number;
    y?: number;
    button?: number;
    buttons?: number;
    pointerId?: number;
    shiftKey?: boolean;
  } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
    button: init.button ?? 0,
    buttons: init.buttons ?? 1,
    shiftKey: init.shiftKey ?? false,
  });
  Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
  return event;
}

describe("createPatGesture", () => {
  function harness() {
    const hitTest = { suspend: vi.fn(), resume: vi.fn() };
    const tapSource = {
      isHeadPoint: vi.fn(() => true),
      handlePatStart: vi.fn(),
      handlePatEnd: vi.fn(),
      handlePatAbort: vi.fn(),
    };
    return { hitTest, tapSource, pat: createPatGesture({ hitTest, tapSource, holdMs: () => 300 }) };
  }

  it("suspends the click-through hit-test for the length of the pat", () => {
    const { hitTest, tapSource, pat } = harness();

    pat.onStart();
    expect(hitTest.suspend).toHaveBeenCalledTimes(1);
    expect(hitTest.resume).not.toHaveBeenCalled();
    expect(tapSource.handlePatStart).toHaveBeenCalledTimes(1);

    pat.onEnd();
    expect(hitTest.resume).toHaveBeenCalledTimes(1);
    expect(tapSource.handlePatEnd).toHaveBeenCalledTimes(1);
  });

  it("resumes the hit-test when the pat is aborted", () => {
    const { hitTest, tapSource, pat } = harness();

    pat.onStart();
    pat.onAbort();
    expect(hitTest.resume).toHaveBeenCalledTimes(1);
    expect(tapSource.handlePatAbort).toHaveBeenCalledTimes(1);
    expect(tapSource.handlePatEnd).not.toHaveBeenCalled();
  });

  it("classifies the press point through the tap source and reads the hold live", () => {
    const { tapSource, pat } = harness();

    expect(pat.isPatPoint({ x: 5, y: 6 })).toBe(true);
    expect(tapSource.isHeadPoint).toHaveBeenCalledWith({ x: 5, y: 6 });
    expect(pat.holdMs()).toBe(300);
  });
});

describe("wireStageGestures", () => {
  beforeEach(() => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    env.invoke.mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setup = async (opts: { travelAbort?: Promise<void> } = {}) => {
    const order: string[] = [];
    const registered: Array<() => void> = [];
    const unlisten = vi.fn();
    env.listen.mockImplementation(async () => unlisten);
    const stage = document.createElement("div");

    let azimuth = 0.2;
    let polar = 1.4;
    const cameraSettings = {
      get: vi.fn(() => ({ zoom: 1, azimuth, polar })),
      setAzimuth: vi.fn((next: number) => {
        azimuth = next;
      }),
      setPolar: vi.fn((next: number) => {
        polar = next;
      }),
    };
    const travelAbort = opts.travelAbort ?? Promise.resolve();
    const locomotion = {
      setDragging: vi.fn((dragging: boolean) => order.push(`setDragging:${dragging}`)),
      cancel: vi.fn(() => order.push("cancel")),
      dropSource: {
        noteUserDrag: vi.fn(() => order.push("noteUserDrag")),
        noteUserDragEnd: vi.fn(() => order.push("noteUserDragEnd")),
      },
      abortTravel: vi.fn(() => travelAbort),
      keepsGeometry: vi.fn(() => false),
    };
    const hitTest = {
      suspend: vi.fn(() => order.push("suspend")),
      resume: vi.fn(() => order.push("resume")),
    };
    const bus = { push: vi.fn() };

    await wireStageGestures({
      stage,
      bus: bus as never,
      renderer: {
        getTapPoints: () => ({
          head: { x: 10, y: 20 },
          chest: null,
          hips: null,
          charHpx: 500,
        }),
        getCurrentMotion: () => null,
      } as never,
      getConfig: () =>
        ({
          avatar: {
            tap: {
              pat_hold_ms: 300,
              spam_window_ms: 1000,
              spam_count: 5,
              region_radius_frac: 0.18,
              region_motions: { head: "head_pat", chest: "embarrassed", hips: "embarrassed" },
              bored_cue: { label: "bored" },
              touch_cue_cooldown_ms: 60_000,
              touch_emotion_hold_ms: 4_000,
            },
            drag_hold_ms: 500,
            gesture_cues: { drag_held: { label: "held" } },
          },
        }) as never,
      getCloseness: () => "neutral",
      drainSignals: () => [],
      pressWokeFromDeep: () => false,
      hitTest,
      locomotion,
      cameraSettings: cameraSettings as never,
      register: (teardown: () => void) => {
        registered.push(teardown);
      },
    });

    return {
      stage,
      order,
      registered,
      unlisten,
      bus,
      hitTest,
      locomotion,
      cameraSettings,
    };
  };

  it("reports a click as a tap after the tap event reached the bus", async () => {
    const s = await setup();

    s.stage.dispatchEvent(pointer("pointerdown", { x: 10, y: 20, pointerId: 1, buttons: 1 }));
    s.stage.dispatchEvent(
      pointer("pointerup", { x: 10, y: 20, pointerId: 1, button: 0, buttons: 0 }),
    );

    expect(s.bus.push).toHaveBeenCalledWith(expect.objectContaining({ event_name: "user.tap" }));
  });

  it("reports a pat start as a tap", async () => {
    vi.useFakeTimers();
    const s = await setup();

    s.stage.dispatchEvent(pointer("pointerdown", { x: 10, y: 20, pointerId: 1, buttons: 1 }));
    await vi.advanceTimersByTimeAsync(300);

    expect(s.bus.push).toHaveBeenCalledWith(
      expect.objectContaining({ event_name: "user.pat_start" }),
    );
  });

  it("on drag start cancels locomotion, suspends the hit-test and waits for the travel abort", async () => {
    const abort = deferred();
    const s = await setup({ travelAbort: abort.promise });

    s.stage.dispatchEvent(pointer("pointerdown", { x: 0, y: 0, pointerId: 1, buttons: 1 }));
    s.stage.dispatchEvent(pointer("pointermove", { x: 10, y: 0, pointerId: 1, buttons: 1 }));

    expect(s.order).toEqual(["setDragging:true", "noteUserDrag", "cancel", "suspend"]);
    expect(s.bus.push).toHaveBeenCalledTimes(1);
    expect(s.bus.push).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "os_event_watcher",
        event_name: "user.drag_start",
      }),
    );
    expect(env.invoke).not.toHaveBeenCalledWith("drag_window");

    abort.resolve();
    await vi.waitFor(() => expect(env.invoke).toHaveBeenCalledWith("drag_window"));
  });

  it("on drag end resumes the hit-test and reports the release", async () => {
    const s = await setup();
    s.stage.dispatchEvent(pointer("pointerdown", { x: 0, y: 0, pointerId: 1, buttons: 1 }));
    s.stage.dispatchEvent(pointer("pointermove", { x: 10, y: 0, pointerId: 1, buttons: 1 }));
    s.order.length = 0;
    s.bus.push.mockClear();

    s.stage.dispatchEvent(
      pointer("pointerup", { x: 10, y: 0, pointerId: 1, button: 0, buttons: 0 }),
    );

    expect(s.order).toEqual(["setDragging:false", "resume", "noteUserDragEnd"]);
    expect(s.bus.push).toHaveBeenCalledTimes(1);
    expect(s.bus.push).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "os_event_watcher",
        event_name: "user.drag_end",
      }),
    );
  });

  it("orbits the camera by the pointer delta times the sensitivity", async () => {
    const s = await setup();

    s.stage.dispatchEvent(
      pointer("pointerdown", { x: 0, y: 0, pointerId: 2, buttons: 1, shiftKey: true }),
    );
    s.stage.dispatchEvent(
      pointer("pointermove", { x: 20, y: -10, pointerId: 2, buttons: 1, shiftKey: true }),
    );
    s.stage.dispatchEvent(
      pointer("pointerup", { x: 20, y: -10, pointerId: 2, button: 0, buttons: 0, shiftKey: true }),
    );

    expect(s.cameraSettings.setAzimuth).toHaveBeenCalledWith(0.2 + 20 * CAMERA_ORBIT_SENSITIVITY);
    expect(s.cameraSettings.setPolar).toHaveBeenCalledWith(1.4 - -10 * CAMERA_ORBIT_SENSITIVITY);
    expect(s.hitTest.suspend).toHaveBeenCalledTimes(1);
    expect(s.hitTest.resume).toHaveBeenCalledTimes(1);
  });

  it("leaves her stored orbit alone while a hold keeps her geometry, as on the settings stage", async () => {
    const s = await setup();
    s.locomotion.keepsGeometry.mockReturnValue(true);

    s.stage.dispatchEvent(
      pointer("pointerdown", { x: 0, y: 0, pointerId: 2, buttons: 1, shiftKey: true }),
    );
    s.stage.dispatchEvent(
      pointer("pointermove", { x: 20, y: -10, pointerId: 2, buttons: 1, shiftKey: true }),
    );

    expect(s.cameraSettings.setAzimuth).not.toHaveBeenCalled();
    expect(s.cameraSettings.setPolar).not.toHaveBeenCalled();
  });

  it("registers initDrag's disposer, which detaches every gesture listener", async () => {
    const s = await setup();
    expect(s.unlisten).not.toHaveBeenCalled();

    for (const teardown of s.registered.splice(0)) teardown();

    expect(s.unlisten).toHaveBeenCalledTimes(1);
    s.stage.dispatchEvent(pointer("pointerdown", { x: 10, y: 20, pointerId: 1, buttons: 1 }));
    s.stage.dispatchEvent(
      pointer("pointerup", { x: 10, y: 20, pointerId: 1, button: 0, buttons: 0 }),
    );
    expect(s.bus.push).not.toHaveBeenCalled();
  });
});
