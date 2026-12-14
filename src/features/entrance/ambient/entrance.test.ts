import { describe, expect, it, vi } from "vitest";
import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { FaceLease } from "../../../renderer";
import { createEntrance, type Entrance, type EntranceDeps, type EntranceVariant } from "./entrance";

// One 1920 × 1080 pt monitor, its work area ending at 1080 pt.
const monitor: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 25, width: 1920, height: 1055 },
  scaleFactor: 2,
};

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

// The run's teardown after any abort: her holds released, never her floor rewritten by dispose.
const teardownAfterAbort = [
  "locomotion hold",
  "passthrough hold",
  "gaze hold",
  "face hold",
  "climb start",
  "subscribe suspended",
  "subscribe turn",
  "play",
  "play aborted",
  "reveal",
  "unsubscribe turn",
  "unsubscribe suspended",
  "climb end",
  "face.release",
  "gaze release",
  "passthrough release",
];

function harness(
  opts: {
    claimed?: boolean;
    reducedMotion?: boolean;
    suspended?: boolean;
    /** Holds the floor placement open until the test resolves it. */
    holdFloor?: boolean;
  } = {},
) {
  const events: string[] = [];
  const floor = deferred();
  if (!opts.holdFloor) floor.resolve();
  const played = deferred();
  let hold: HoldOptions | undefined;
  let suspendedListener: ((suspended: boolean) => void) | null = null;
  let turnListener: (() => void) | null = null;
  const face: FaceLease = {
    release: vi.fn(() => {
      events.push("face.release");
    }),
    releaseAfterHold: vi.fn(),
  };
  const variant: EntranceVariant = {
    play: vi.fn(async (_target: ScreenMonitor, signal: AbortSignal) => {
      events.push("play");
      await Promise.race([
        played.promise,
        new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        ),
      ]);
      events.push(signal.aborted ? "play aborted" : "play finished");
    }),
  };
  const deps: EntranceDeps = {
    variant,
    claimLaunch: vi.fn<EntranceDeps["claimLaunch"]>(async () => opts.claimed ?? true),
    reducedMotion: () => opts.reducedMotion ?? false,
    isSuspended: () => opts.suspended ?? false,
    subscribeSuspended: vi.fn<EntranceDeps["subscribeSuspended"]>((listener) => {
      suspendedListener = listener;
      events.push("subscribe suspended");
      return () => {
        events.push("unsubscribe suspended");
      };
    }),
    subscribeTurnStart: vi.fn<EntranceDeps["subscribeTurnStart"]>((listener) => {
      turnListener = listener;
      events.push("subscribe turn");
      return () => {
        events.push("unsubscribe turn");
      };
    }),
    listMonitors: async () => [monitor],
    screenWindow: () => ({ frame: async () => ({ x: 200, y: 300, width: 400, height: 600 }) }),
    holdLocomotion: vi.fn<EntranceDeps["holdLocomotion"]>((_holder, on, options) => {
      if (on) hold = options;
      events.push(on ? "locomotion hold" : "locomotion release");
    }),
    holdPassthrough: vi.fn((_holder: string) => {
      events.push("passthrough hold");
      return () => {
        events.push("passthrough release");
      };
    }),
    holdGazeDisabled: vi.fn((_holder: string) => {
      events.push("gaze hold");
      return () => {
        events.push("gaze release");
      };
    }),
    holdNeutralFace: vi.fn(() => {
      events.push("face hold");
      return face;
    }),
    pushClimbStart: vi.fn(() => {
      events.push("climb start");
    }),
    pushClimbEnd: vi.fn(() => {
      events.push("climb end");
    }),
    revealStage: vi.fn(() => {
      events.push("reveal");
    }),
    placeOnFloor: vi.fn(async () => {
      events.push("floor started");
      await floor.promise;
      events.push("floor done");
    }),
  };
  const entrance: Entrance = createEntrance(deps);
  return {
    deps,
    entrance,
    events,
    finishPlay: (): void => played.resolve(),
    resolveFloor: (): void => floor.resolve(),
    suspend: (on: boolean): void => suspendedListener?.(on),
    turnStart: (): void => turnListener?.(),
    agentTakesHer: async (): Promise<void> => {
      await hold?.onAbort?.("agent");
    },
  };
}

describe("createEntrance", () => {
  it("runs the variant under the entrance holds and releases them after the floor placement", async () => {
    const h = harness({ holdFloor: true });
    h.entrance.reserve();
    expect(h.entrance.isRunning()).toBe(true);
    const started = h.entrance.start();
    await flush();
    expect(h.deps.variant.play).toHaveBeenCalledTimes(1);
    h.finishPlay();
    await flush();
    expect(h.entrance.isRunning()).toBe(true);
    h.resolveFloor();
    await started;
    expect(h.entrance.isRunning()).toBe(false);
    expect(h.events).toEqual([
      "locomotion hold",
      "passthrough hold",
      "gaze hold",
      "face hold",
      "climb start",
      "subscribe suspended",
      "subscribe turn",
      "play",
      "play finished",
      "reveal",
      "unsubscribe turn",
      "unsubscribe suspended",
      "climb end",
      "face.release",
      "gaze release",
      "passthrough release",
      "floor started",
      "floor done",
      "locomotion release",
    ]);
  });

  it("holds her until the floor placement finishes when an agent move takes her", async () => {
    const h = harness({ holdFloor: true });
    const started = h.entrance.start();
    await flush();
    expect(h.deps.holdLocomotion).toHaveBeenCalledWith(
      "entrance",
      true,
      expect.objectContaining({ keepsGeometry: true, pausesKeepOnScreen: true }),
    );
    const settled = h.agentTakesHer();
    await flush();
    expect(h.entrance.isRunning()).toBe(true);
    h.resolveFloor();
    await settled;
    await started;
    expect(h.entrance.isRunning()).toBe(false);
    expect(h.events).toEqual([
      ...teardownAfterAbort,
      "floor started",
      "floor done",
      "locomotion release",
    ]);
  });

  it("aborts when the machine suspends mid-entrance", async () => {
    const h = harness();
    const started = h.entrance.start();
    await flush();
    expect(h.deps.subscribeSuspended).toHaveBeenCalledTimes(1);
    h.suspend(true);
    await started;
    expect(h.entrance.isRunning()).toBe(false);
    expect(h.events).toEqual([
      ...teardownAfterAbort,
      "floor started",
      "floor done",
      "locomotion release",
    ]);
  });

  it("aborts when the backend starts a turn mid-entrance", async () => {
    const h = harness();
    const started = h.entrance.start();
    await flush();
    expect(h.deps.subscribeTurnStart).toHaveBeenCalledTimes(1);
    h.turnStart();
    await started;
    expect(h.entrance.isRunning()).toBe(false);
    expect(h.events).toEqual([
      ...teardownAfterAbort,
      "floor started",
      "floor done",
      "locomotion release",
    ]);
  });

  it("aborts on dispose without rewriting her floor", async () => {
    const h = harness();
    const started = h.entrance.start();
    await flush();
    expect(h.deps.holdLocomotion).toHaveBeenCalledTimes(1);
    h.entrance.dispose();
    await started;
    expect(h.entrance.isRunning()).toBe(false);
    expect(h.events).toEqual([...teardownAfterAbort, "locomotion release"]);
  });

  it.each([
    ["reduced motion", { reducedMotion: true }],
    ["a suspended machine", { suspended: true }],
  ] as const)("skips the entrance under %s and still places her on the floor", async (_name, opts) => {
    const h = harness(opts);
    h.entrance.reserve();
    await h.entrance.start();
    expect(h.deps.claimLaunch).toHaveBeenCalledTimes(1);
    expect(h.deps.variant.play).not.toHaveBeenCalled();
    expect(h.deps.holdLocomotion).not.toHaveBeenCalled();
    expect(h.events).toEqual(["reveal", "floor started", "floor done"]);
    expect(h.entrance.isRunning()).toBe(false);
  });

  it("reveals the stage without placing her when the launch claim was already taken", async () => {
    const h = harness({ claimed: false });
    h.entrance.reserve();
    await h.entrance.start();
    expect(h.deps.placeOnFloor).not.toHaveBeenCalled();
    expect(h.events).toEqual(["reveal"]);
    expect(h.entrance.isRunning()).toBe(false);
  });

  it("ignores a second start call while active", async () => {
    const h = harness();
    const first = h.entrance.start();
    await flush();
    await h.entrance.start();
    expect(h.entrance.isRunning()).toBe(true);
    expect(h.deps.claimLaunch).toHaveBeenCalledTimes(1);
    expect(h.deps.variant.play).toHaveBeenCalledTimes(1);
    h.finishPlay();
    await first;
    expect(h.entrance.isRunning()).toBe(false);
  });
});
