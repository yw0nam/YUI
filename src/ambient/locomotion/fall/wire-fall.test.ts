import { afterEach, describe, expect, it, vi } from "vitest";
import type { WindowRect } from "../../../contract";

// wireFaller only builds the loop under Tauri, so capture the deps it hands createFaller
// and drive the landing callback directly.
const fallerDrop = vi.fn(async (_opts?: unknown) => true);
const fallerStop = vi.fn();
const createFaller = vi.fn((_deps: Record<string, (arg: never) => void>) => ({
  drop: fallerDrop,
  cancel: () => {},
  stop: fallerStop,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));
vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: vi.fn(async () => []),
}));

import { wireFaller } from "./wire-fall";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

const TARGET: WindowRect = {
  x: 400,
  y: 1100,
  width: 600,
  height: 400,
  name: "Chat",
  ownerName: "Messages",
  pid: 11,
  windowNumber: 5,
  threadsWindow: false,
};

async function wire(
  opts: { isEnabled?: () => boolean; ready?: Promise<void>; skipInitialPlace?: boolean } = {},
) {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  createFaller.mockClear();
  fallerDrop.mockClear();
  fallerStop.mockClear();
  const pushed: Array<{ event_name: string; payload?: Record<string, unknown> }> = [];
  const onWindowLand = vi.fn();
  const handle = wireFaller({
    isEnabled: opts.isEnabled ?? (() => true),
    createFaller: createFaller as never,
    bus: { push: (env: { event_name: string }) => pushed.push(env) } as never,
    renderer: {} as never,
    footprint: async () => null,
    travelFrame: { getWindow: () => ({}) as never, ready: opts.ready ?? Promise.resolve() },
    getFallConfig: () => ({}) as never,
    getFloorTolerancePx: () => 24,
    getGestureCues: () => ({ dropped: { label: "dropped from mid-air" } }) as never,
    setHitTestMoving: () => {},
    onWindowLand,
    holds: { held: () => false, onReleased: () => () => {} },
    log: noopLog,
    ...(opts.skipInitialPlace !== undefined ? { skipInitialPlace: opts.skipInitialPlace } : {}),
  });
  if (!opts.ready) {
    await vi.waitFor(() => expect(createFaller).toHaveBeenCalled());
    if (!opts.skipInitialPlace)
      await vi.waitFor(() => expect(fallerDrop).toHaveBeenCalledWith({ place: true }));
  }
  return {
    get deps() {
      return createFaller.mock.calls[0][0] as unknown as {
        onLand(landing: { heightPx: number; surface: unknown; fell: boolean }): void;
        onCue(
          heightPx: number,
          byUser: boolean,
          surface: { kind: "floor" } | { kind: "window"; target: WindowRect },
        ): void;
        onStart(): void;
        onEnd(): void;
      };
    },
    pushed,
    onWindowLand,
    handle,
  };
}

describe("wireFaller — fall toggle", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the switch on every drop: on drops, off leaves her where she hangs", async () => {
    let enabled = true;
    const { handle } = await wire({ isEnabled: () => enabled });
    fallerDrop.mockClear();

    handle.drop();
    expect(fallerDrop).toHaveBeenCalledTimes(1);

    enabled = false;
    handle.drop();
    expect(fallerDrop).toHaveBeenCalledTimes(1);

    enabled = true;
    handle.drop();
    expect(fallerDrop).toHaveBeenCalledTimes(2);
    handle.dispose();
    expect(fallerStop).toHaveBeenCalledTimes(1);
  });

  it("places the character after the loop is built even when falling is disabled", async () => {
    let ready!: () => void;
    const { handle } = await wire({
      isEnabled: () => false,
      ready: new Promise<void>((resolve) => (ready = resolve)),
    });
    expect(fallerDrop).not.toHaveBeenCalled();

    ready();
    await vi.waitFor(() => expect(fallerDrop).toHaveBeenCalledWith({ place: true }));
    fallerDrop.mockClear();
    await handle.drop();
    expect(fallerDrop).not.toHaveBeenCalled();
  });
});

describe("wireFaller — placement", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The entrance walk owns the floor placement, so the loop must not also drop her at boot.
  it("skips the boot placement when the caller places her itself", async () => {
    await wire({ skipInitialPlace: true });

    expect(createFaller).toHaveBeenCalledTimes(1);
    expect(fallerDrop).not.toHaveBeenCalled();
  });

  it("places on demand even while the fall switch is off", async () => {
    const { handle } = await wire({ isEnabled: () => false });
    fallerDrop.mockClear();

    await handle.drop({ place: true });

    expect(fallerDrop).toHaveBeenCalledWith({ place: true });
  });

  it("places on demand that arrives before the loop is ready, once it is", async () => {
    let ready!: () => void;
    const { handle } = await wire({
      isEnabled: () => false,
      skipInitialPlace: true,
      ready: new Promise<void>((resolve) => (ready = resolve)),
    });

    let placed = false;
    const dropping = handle.drop({ place: true }).then(() => {
      placed = true;
    });
    await Promise.resolve();
    expect(placed).toBe(false);

    ready();
    await dropping;
    expect(fallerDrop.mock.calls).toEqual([[{ place: true }]]);
  });
});

describe("wireFaller — landing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("names no window on a landing that reached the floor", async () => {
    const { deps, pushed, onWindowLand } = await wire();

    deps.onLand({ heightPx: 780.4, surface: { kind: "floor", y: 1500 }, fell: true });

    expect(pushed).toEqual([
      expect.objectContaining({
        event_name: "user.fall_land",
        payload: { height_px: 780, landed_on: "floor", app: null, window_title: null },
      }),
    ]);
    expect(onWindowLand).not.toHaveBeenCalled();
  });

  it("names the window a landing came down on and hands it to the perch loop", async () => {
    const { deps, pushed, onWindowLand } = await wire();

    deps.onLand({
      heightPx: 380,
      surface: { kind: "window", y: 1100, target: TARGET },
      fell: true,
    });

    expect(pushed).toEqual([
      expect.objectContaining({
        event_name: "user.fall_land",
        payload: {
          height_px: 380,
          landed_on: "window",
          app: "Messages",
          window_title: "Chat",
        },
      }),
    ]);
    expect(onWindowLand).toHaveBeenCalledWith(TARGET);
  });

  it("hands over a snapped window landing without announcing a fall", async () => {
    const { deps, pushed, onWindowLand } = await wire();

    deps.onLand({
      heightPx: 60,
      surface: { kind: "window", y: 1100, target: TARGET },
      fell: false,
    });

    expect(pushed).toEqual([]);
    expect(onWindowLand).toHaveBeenCalledWith(TARGET);
  });
});

describe("wireFaller — fall posture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pushes avatar.fall_start on start and avatar.fall_end on end", async () => {
    const { deps, pushed } = await wire();

    deps.onStart();
    deps.onEnd();

    expect(pushed).toEqual([
      expect.objectContaining({ source: "os_event_watcher", event_name: "avatar.fall_start" }),
      expect.objectContaining({ source: "os_event_watcher", event_name: "avatar.fall_end" }),
    ]);
  });
});

describe("wireFaller — the dropped cue", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<[string, boolean, { kind: "floor" } | { kind: "window"; target: WindowRect }]>([
    ["floor", false, { kind: "floor" }],
    ["window", true, { kind: "window", target: TARGET }],
  ])("pushes proactive.dropped with by_user, height and the %s landing, and no override", async (_name, byUser, surface) => {
    const { deps, pushed } = await wire();

    deps.onCue(400, byUser, surface);

    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toEqual({
      source: "os_event_watcher",
      event_name: "proactive.dropped",
      ts: expect.any(Number),
      payload: {
        cue_id: "dropped",
        label: "dropped from mid-air",
        height_px: 400,
        by_user: byUser,
        landed_on: surface.kind,
        app: surface.kind === "window" ? "Messages" : null,
        window_title: surface.kind === "window" ? "Chat" : null,
      },
    });
    expect(pushed[0]).not.toHaveProperty("dnd_override");
  });
});
