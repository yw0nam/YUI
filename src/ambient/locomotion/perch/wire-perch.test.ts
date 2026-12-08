import { afterEach, describe, expect, it, vi } from "vitest";

// wirePercher only builds the loop under Tauri, so capture the deps it hands createPercher
// and createJumper, and drive the cue callbacks directly.
const { createPercher, createJumper, landOn, percherStop } = vi.hoisted(() => {
  const landOn = vi.fn();
  const percherStop = vi.fn();
  return {
    landOn,
    percherStop,
    createPercher: vi.fn((_deps: Record<string, () => void>) => ({
      start: () => {},
      cancel: () => {},
      stop: percherStop,
      landOn,
    })),
    createJumper: vi.fn((_deps: Record<string, () => void>) => ({
      jump: async () => "landed" as const,
      cancel: () => {},
    })),
  };
});
vi.mock("./percher", () => ({ createPercher }));
vi.mock("./jumper", () => ({ createJumper }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: vi.fn(async () => []),
  cursorPosition: vi.fn(async () => ({ x: 0, y: 0 })),
  getCurrentWindow: vi.fn(() => ({})),
  primaryMonitor: vi.fn(async () => null),
}));

import { wirePercher } from "./wire-perch";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

async function wire() {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  createPercher.mockClear();
  createJumper.mockClear();
  landOn.mockClear();
  percherStop.mockClear();
  const pushed: Array<{ event_name: string }> = [];
  const setHitTestMoving = vi.fn();
  const onTargetLost = vi.fn();
  const onStepOff = vi.fn();
  const handle = wirePercher({
    bus: { push: (env: { event_name: string }) => pushed.push(env) } as never,
    renderer: {} as never,
    footprint: async () => null,
    getPerchWalkConfig: () => ({}) as never,
    getJumpConfig: () => ({}) as never,
    getFallConfig: () => ({}) as never,
    getMotionKind: () => undefined,
    isBusy: () => false,
    walker: { walkTo: async () => "arrived" as const, cancel: () => {} },
    sitter: {} as never,
    dropSource: {} as never,
    onHostLost: () => {},
    onTargetLost,
    onStepOff,
    setHitTestMoving,
    log: noopLog,
  });
  await vi.waitFor(() => expect(createPercher).toHaveBeenCalled());
  return {
    handle,
    deps: createPercher.mock.calls[0][0],
    jumperDeps: createJumper.mock.calls[0][0],
    pushed,
    setHitTestMoving,
    onTargetLost,
    onStepOff,
  };
}

describe("wirePercher", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ends the walk on a cancelled stroll, the same as on an arrival", async () => {
    const { handle, deps, pushed, setHitTestMoving } = await wire();

    deps.onWalkCancel();

    expect(pushed.map((env) => env.event_name)).toEqual(["avatar.walk_end"]);
    expect(setHitTestMoving).toHaveBeenCalledWith(false);
    handle.dispose();
    expect(percherStop).toHaveBeenCalledTimes(1);
  });

  it("drops the character when a jump loses the window it was aiming at", async () => {
    const { deps, pushed, onTargetLost } = await wire();

    deps.onTargetLost();

    expect(onTargetLost).toHaveBeenCalledTimes(1);
    expect(pushed).toEqual([]);
  });

  it("announces a takeoff as a tier-1 local avatar event", async () => {
    const { deps, pushed } = await wire();

    deps.onTakeoff();

    expect(pushed.map((env) => env.event_name)).toEqual(["avatar.jump"]);
  });

  it("drops the character when the ambient step-off walks her off the edge", async () => {
    const { deps, pushed, onStepOff } = await wire();

    deps.onStepOff();

    expect(onStepOff).toHaveBeenCalledTimes(1);
    expect(pushed).toEqual([]);
  });

  it("hands a window a fall came down on to the perch loop", async () => {
    const { handle } = await wire();
    const target = { windowNumber: 5, name: "Chat", ownerName: "Messages" };

    handle.landOn(target as never);

    expect(landOn).toHaveBeenCalledWith(target);
  });

  it("hands the jumper the readers it needs and no cue of its own", async () => {
    const { jumperDeps } = await wire();

    // The takeoff cue belongs to the percher, which abandons the old seat on the same beat.
    expect(Object.keys(jumperDeps).sort()).toEqual([
      "getConfig",
      "getWindow",
      "listWindows",
      "renderer",
    ]);
  });
});
