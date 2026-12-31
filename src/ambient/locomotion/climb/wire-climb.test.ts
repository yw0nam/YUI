import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tauri is the only boundary faked here; the climber loop runs for real.
const env = vi.hoisted(() => ({
  invoke: vi.fn<typeof import("@tauri-apps/api/core").invoke>(),
  getCurrentWindow: vi.fn<typeof import("@tauri-apps/api/window").getCurrentWindow>(),
  availableMonitors: vi.fn<typeof import("@tauri-apps/api/window").availableMonitors>(),
  cursorPosition: vi.fn<typeof import("@tauri-apps/api/window").cursorPosition>(),
  primaryMonitor: vi.fn<typeof import("@tauri-apps/api/window").primaryMonitor>(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: env.invoke,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: env.getCurrentWindow,
  availableMonitors: env.availableMonitors,
  cursorPosition: env.cursorPosition,
  primaryMonitor: env.primaryMonitor,
}));

import type { Window } from "@tauri-apps/api/window";
import type { Logger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import type { TravelFrameHandle } from "../travel/wire-travel-frame";
import { wireClimber } from "./wire-climb";

const noopLog: Logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// readRead resolves after the dynamic imports reach the readiness await.
function startClimber() {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const readRead = deferred();
  const ready = deferred();
  let hooks = 0;
  let unsubscribed = 0;
  const renderer = {
    onTick: (_fn: (ctx: { dt: number; elapsed: number }) => void) => {
      hooks += 1;
      return () => {
        unsubscribed += 1;
      };
    },
  };
  const travelFrame: TravelFrameHandle = {
    getWindow: () => ({}) as never,
    frameWindow: () => ({}) as never,
    listMonitors: async () => [],
    travel: {} as never,
    abort: async () => {},
    dispose: () => {},
    get ready() {
      readRead.resolve();
      return ready.promise;
    },
  };
  const handle = wireClimber({
    bus: {} as never,
    renderer: renderer as unknown as Renderer,
    footprint: async () => null,
    travelFrame,
    getClimbConfig: () => ({}) as never,
    getDescendConfig: () => ({}) as never,
    getFallConfig: () => ({}) as never,
    getWalkConfig: () => ({}) as never,
    isPeeking: () => false,
    isDragging: () => false,
    isBusy: () => false,
    walker: { walkTo: async () => "arrived" as const, cancel: () => {} },
    faller: { drop: async () => {}, cancel: () => {} },
    sitter: {
      sitDown: async () => "done" as const,
      standUp: async () => "done" as const,
      cancel: () => {},
    },
    dropSource: { adoptSit: () => {}, armedSit: () => null, release: () => {} },
    setHitTestMoving: () => {},
    log: noopLog,
  });
  return {
    handle,
    readRead,
    ready,
    renderer,
    subscribed: () => hooks,
    unsubscribed: () => unsubscribed,
  };
}

describe("wireClimber", () => {
  beforeEach(() => {
    env.invoke.mockResolvedValue([] as never);
    env.getCurrentWindow.mockReturnValue({} as unknown as Window);
    env.availableMonitors.mockResolvedValue([]);
    env.cursorPosition.mockResolvedValue({ x: 0, y: 0 } as never);
    env.primaryMonitor.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("latches a disable made before the travel frame is ready, then forwards toggles until dispose", async () => {
    const s = startClimber();
    s.handle.setEnabled(false);
    await s.readRead.promise;
    s.ready.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.subscribed()).toBe(0);
    expect(s.unsubscribed()).toBe(0);
    s.handle.setEnabled(true);
    expect(s.subscribed()).toBe(1);
    expect(s.unsubscribed()).toBe(0);
    s.handle.dispose();
    expect(s.unsubscribed()).toBe(1);
    s.handle.setEnabled(false);
    expect(s.subscribed()).toBe(1);
    expect(s.unsubscribed()).toBe(1);
  });

  it("never starts a climber when disposed before the travel frame is ready", async () => {
    const s = startClimber();
    await s.readRead.promise;
    s.handle.dispose();
    s.ready.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.subscribed()).toBe(0);
    expect(s.unsubscribed()).toBe(0);
  });
});
