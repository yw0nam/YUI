import { describe, expect, it, vi } from "vitest";
import type { DropOptions } from "../../ambient/locomotion/fall/faller";
import type { HoldOptions } from "../../ambient/locomotion/hold/holds";
import type { EntranceConfig } from "../../config/validators/avatar/types";
import type { BusEnvelope } from "../../dispatcher/core/event-bus";
import type { ScreenMonitor } from "../../io/window/geometry/screen-geometry";
import type { MotionClaim, Renderer } from "../../renderer";
import {
  claimEntranceLaunch,
  ENTRANCE_LAUNCH_KEY,
  shouldAttemptEntrance,
  type WireEntranceDeps,
  wireEntrance,
} from "./wire-entrance";

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    entries,
    storage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
    },
  };
}

describe("claimEntranceLaunch", () => {
  it("claims once per app process and writes the launch stamp", async () => {
    const { entries, storage } = memoryStorage();
    const readAppStartedAt = async () => 1_700_000_000_000;

    expect(await claimEntranceLaunch({ storage, readAppStartedAt })).toBe(true);
    expect(entries.get(ENTRANCE_LAUNCH_KEY)).toBe("1700000000000");
    // A reload or preset switch keeps the same process, so it must not climb again.
    expect(await claimEntranceLaunch({ storage, readAppStartedAt })).toBe(false);
  });

  it("claims again when a new app process started", async () => {
    const { entries, storage } = memoryStorage();
    await claimEntranceLaunch({ storage, readAppStartedAt: async () => 1 });

    expect(await claimEntranceLaunch({ storage, readAppStartedAt: async () => 2 })).toBe(true);
    expect(entries.get(ENTRANCE_LAUNCH_KEY)).toBe("2");
  });

  it("declines cleanly when the launch stamp cannot be read, and claims once a real one arrives", async () => {
    const { storage } = memoryStorage();
    const setItem = vi.spyOn(storage, "setItem");

    await expect(
      claimEntranceLaunch({
        storage,
        readAppStartedAt: async () => {
          throw new Error("no launch stamp");
        },
      }),
    ).resolves.toBe(false);
    expect(setItem).not.toHaveBeenCalled();

    expect(await claimEntranceLaunch({ storage, readAppStartedAt: async () => 7 })).toBe(true);
  });
});

describe("shouldAttemptEntrance", () => {
  const base = { claimed: true, enabled: true, reducedMotion: false, suspended: false };

  it("attempts on a claimed boot with the setting on and nothing blocking it", () => {
    expect(shouldAttemptEntrance(base)).toBe(true);
  });

  it.each([
    ["the launch token belongs to another boot", { claimed: false }],
    ["launch entrance is off", { enabled: false }],
    ["reduced motion is on", { reducedMotion: true }],
    ["she is suspended", { suspended: true }],
  ])("skips when %s", (_label, override) => {
    expect(shouldAttemptEntrance({ ...base, ...override })).toBe(false);
  });
});

const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 25, width: 1920, height: 1055 },
  scaleFactor: 1,
};

const NORMAL_FRAME = { x: 760, y: 480, width: 400, height: 600 };

const CONFIG: EntranceConfig = {
  wide_width_ratio: 2,
  wide_height_ratio: 2.5,
  peek_zoom: 2,
  clip_floor_y: 0.92,
};

function fakeRenderer(motions: "none" | "hang") {
  const face = { release: vi.fn(), releaseAfterHold: vi.fn() };
  const showFace = vi.fn<Renderer["showFace"]>(() => face);
  const setBottomEdgeGrip = vi.fn<Renderer["setBottomEdgeGrip"]>(() => {});
  const playMotion = vi.fn<Renderer["playMotion"]>((motion) => {
    if (!motion || motions === "none") return null;
    const claim: MotionClaim = { id: motion.id, isActive: () => true, release: () => true };
    return claim;
  });
  const renderer: WireEntranceDeps["renderer"] = {
    preloadMotion: vi.fn(async () => {}),
    playMotion,
    releaseKeptMotion: vi.fn(),
    onTick: vi.fn(() => () => {}),
    onMotionChange: vi.fn(() => () => {}),
    setFloorClipY: vi.fn(),
    setViewWindow: vi.fn(),
    resizeWith: vi.fn<Renderer["resizeWith"]>(async (_framing, resizeWindow) => {
      await resizeWindow();
    }),
    setStageFraming: vi.fn(),
    getFrameFit: vi.fn(() => null),
    getFloorSeamShare: vi.fn(() => 0.9),
    setBottomEdgeGrip,
    getCurrentMotionTime: vi.fn(() => 0),
    getMotionDuration: vi.fn(() => 1),
    showFace,
  };
  return { renderer, face, playMotion, setBottomEdgeGrip };
}

function harness(opts: { motions?: "none" | "hang"; claim?: boolean } = {}) {
  const stage = { classList: { remove: vi.fn() } };
  const { renderer, face, playMotion, setBottomEdgeGrip } = fakeRenderer(opts.motions ?? "hang");
  const holdCalls: Array<{ holder: string; on: boolean; opts?: HoldOptions }> = [];
  const drops: DropOptions[] = [];
  const pushes: BusEnvelope[] = [];
  const passthroughRelease = vi.fn();
  const gazeRelease = vi.fn();
  const passthroughHolders: string[] = [];
  const gazeHolders: string[] = [];
  const busyListeners = new Set<(busy: boolean) => void>();
  const speechListeners = new Set<() => void>();
  const suspensionListeners = new Set<() => void>();
  let suspended = false;
  const teardowns: Array<() => void> = [];

  const deps: WireEntranceDeps = {
    stage,
    renderer,
    locomotion: {
      ready: Promise.resolve(),
      hold: (holder, on, holdOpts) => {
        holdCalls.push({ holder, on, opts: holdOpts });
      },
      drop: async (dropOpts) => {
        drops.push(dropOpts);
      },
      frame: {
        frameWindow: () => ({
          frame: async () => NORMAL_FRAME,
          moveTo: async () => {},
          setFrame: async () => {},
        }),
        listMonitors: async () => [MONITOR],
      },
    },
    hitTest: {
      holdPassthrough: (holder) => {
        passthroughHolders.push(holder);
        return passthroughRelease;
      },
    },
    gaze: {
      holdDisabled: (holder) => {
        gazeHolders.push(holder);
        return gazeRelease;
      },
    },
    bus: {
      push: (env) => {
        pushes.push(env);
        return true;
      },
    },
    hold: {
      suspended: () => suspended,
      subscribe: (cb) => {
        suspensionListeners.add(cb);
        return () => suspensionListeners.delete(cb);
      },
    },
    subscribePipelineBusy: (cb) => {
      busyListeners.add(cb);
      return () => busyListeners.delete(cb);
    },
    onUtteranceStart: (cb) => {
      speechListeners.add(cb);
      return () => speechListeners.delete(cb);
    },
    getConfig: () => CONFIG,
    register: (teardown) => teardowns.push(teardown),
    claimLaunch: async () => opts.claim ?? true,
    reducedMotion: () => false,
    refitTo: async () => {},
  };

  const entrance = wireEntrance(deps);
  entrance.reserve();
  const started = entrance.start();
  return {
    entrance,
    started,
    stage,
    renderer,
    face,
    playMotion,
    setBottomEdgeGrip,
    holdCalls,
    drops,
    pushes,
    passthroughRelease,
    gazeRelease,
    passthroughHolders,
    gazeHolders,
    playing: async () => {
      await vi.waitFor(() => expect(playMotion).toHaveBeenCalled());
    },
    busy: (value: boolean) => {
      for (const cb of busyListeners) cb(value);
    },
    speak: () => {
      for (const cb of speechListeners) cb();
    },
    suspend: () => {
      suspended = true;
      for (const cb of suspensionListeners) cb();
    },
    teardown: () => {
      for (const teardown of teardowns) teardown();
    },
  };
}

describe("wireEntrance", () => {
  it("reveals her stage and lands her on the floor once the climb is over", async () => {
    const s = harness({ motions: "none" });

    await s.started;

    expect(s.stage.classList.remove).toHaveBeenCalledWith("is-entrance-hidden");
    expect(s.drops).toEqual([{ place: true }]);
    expect(s.pushes.map((env) => env.event_name)).toEqual([
      "avatar.climb_start",
      "avatar.climb_end",
    ]);
    expect(s.entrance.isRunning()).toBe(false);
  });

  it("holds her body, clicks, gaze and a neutral face for the climb, and gives each one back", async () => {
    const s = harness();

    await s.playing();

    expect(s.holdCalls[0]).toMatchObject({
      holder: "entrance",
      on: true,
      opts: { keepsGeometry: true, pausesKeepOnScreen: true },
    });
    expect(s.renderer.showFace).toHaveBeenCalledWith({ id: "neutral", transition_ms: 0 });
    expect(s.passthroughHolders).toEqual(["entrance"]);
    expect(s.gazeHolders).toEqual(["entrance"]);

    s.busy(true);
    await s.started;

    expect(s.face.release).toHaveBeenCalledOnce();
    expect(s.passthroughRelease).toHaveBeenCalledOnce();
    expect(s.gazeRelease).toHaveBeenCalledOnce();
    // The bottom-edge grip arms before the peek plays and is released by the entrance's cleanup.
    expect(s.setBottomEdgeGrip.mock.calls).toEqual([[true], [false]]);
    expect(s.setBottomEdgeGrip.mock.invocationCallOrder[0]).toBeLessThan(
      s.playMotion.mock.invocationCallOrder[0],
    );
    expect(s.holdCalls.at(-1)).toMatchObject({ holder: "entrance", on: false });
    expect(s.drops).toEqual([{ place: true }]);
  });

  it("ends the climb and puts her on the floor when a backend turn starts", async () => {
    const s = harness();
    await s.playing();

    s.busy(true);
    await s.started;

    expect(s.drops).toEqual([{ place: true }]);
    expect(s.pushes.at(-1)?.event_name).toBe("avatar.climb_end");
  });

  it("ends the climb and puts her on the floor when her speech starts", async () => {
    const s = harness();
    await s.playing();

    s.speak();
    await s.started;

    expect(s.drops).toEqual([{ place: true }]);
    expect(s.pushes.at(-1)?.event_name).toBe("avatar.climb_end");
  });

  it("ends the climb and puts her on the floor when she is suspended", async () => {
    const s = harness();
    await s.playing();

    s.suspend();
    await s.started;

    expect(s.drops).toEqual([{ place: true }]);
    expect(s.pushes.at(-1)?.event_name).toBe("avatar.climb_end");
  });

  it("disposing through the registered teardown gives her stage back and leaves her floor alone", async () => {
    const s = harness();
    await s.playing();

    s.teardown();
    await s.started;

    expect(s.entrance.isRunning()).toBe(false);
    expect(s.stage.classList.remove).toHaveBeenCalledWith("is-entrance-hidden");
    expect(s.drops).toEqual([]);
  });
});
