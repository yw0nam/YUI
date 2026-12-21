import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtifactOp, ArtifactPayload } from "../bridge/artifact-bridge";
import { createArtifactWindowController } from "./artifact-window";

const hoisted = vi.hoisted(() => {
  const state = {
    tauri: true,
    windows: new Map<string, FakeWin>(),
    failCreate: false,
    moveListeners: new Set<() => void>(),
  };
  interface FakeWin {
    label: string;
    shown: boolean;
    destroyed: boolean;
    show: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    once: ReturnType<typeof vi.fn>;
    onMoved: ReturnType<typeof vi.fn>;
  }
  const makeWin = (label: string): FakeWin => {
    const win: FakeWin = {
      label,
      shown: false,
      destroyed: false,
      show: vi.fn(async () => {
        win.shown = true;
      }),
      hide: vi.fn(async () => {
        win.shown = false;
      }),
      destroy: vi.fn(async () => {
        win.destroyed = true;
        state.windows.delete(label);
      }),
      once: vi.fn(async (_event: string, cb: () => void) => {
        cb();
        return () => {};
      }),
      onMoved: vi.fn(async (cb: () => void) => {
        state.moveListeners.add(cb);
        return () => {
          state.moveListeners.delete(cb);
        };
      }),
    };
    return win;
  };
  return { state, makeWin };
});

vi.mock("../../../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../tauri-env")>()),
  isTauri: () => hoisted.state.tauri,
}));

vi.mock("../../../../io/window/openers/create-app-window", () => ({
  createAppWindow: vi.fn(async (label: string) => {
    if (hoisted.state.failCreate) throw new Error("os refused");
    const win = hoisted.makeWin(label);
    hoisted.state.windows.set(label, win);
    return win;
  }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(async (label: string) => hoisted.state.windows.get(label) ?? null),
  },
}));

vi.mock("../../../../io/window/geometry/tauri-frame-window", () => ({
  screenWindow: () => ({
    frame: vi.fn(async () => ({ x: 532, y: 100, width: 436, height: 476 })),
    resize: vi.fn(async () => {}),
    moveTo: vi.fn(async () => {}),
    onMoved: vi.fn(async (cb: (p: { x: number; y: number }) => void) => {
      const fn = () => cb({ x: 100, y: 100 });
      hoisted.state.moveListeners.add(fn);
      return () => hoisted.state.moveListeners.delete(fn);
    }),
  }),
}));

function makeBridge() {
  const sent: ArtifactPayload[] = [];
  const closes: number[] = [];
  const enters: Array<{ side: "left" | "right" }> = [];
  const opListeners = new Set<(op: ArtifactOp) => void>();
  return {
    sent,
    closes,
    enters,
    emitOp(op: ArtifactOp) {
      for (const cb of [...opListeners]) cb(op);
    },
    bridge: {
      emitShow: vi.fn((_target: string, payload: ArtifactPayload) => {
        sent.push(payload);
      }),
      emitEnter: vi.fn((_target: string, side: "left" | "right") => {
        enters.push({ side });
      }),
      emitClose: vi.fn((_target: string, generation: number) => {
        closes.push(generation);
      }),
      onOp: (cb: (op: ArtifactOp) => void) => {
        opListeners.add(cb);
        return () => opListeners.delete(cb);
      },
    },
  };
}

describe("createArtifactWindowController", () => {
  beforeEach(() => {
    hoisted.state.tauri = true;
    hoisted.state.windows.clear();
    hoisted.state.failCreate = false;
    hoisted.state.moveListeners.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens non-always-on-top, waits for presented ack, and reports shown/updated", async () => {
    const b = makeBridge();
    const openUrl = vi.fn(async () => {});
    const ctrl = createArtifactWindowController({
      presetId: null,
      rect: async () => ({ x: 532, y: 100, width: 436, height: 476, side: "right" }),
      bridge: b.bridge,
      openUrl,
    });

    const first = ctrl.show({ title: "Doc", kind: "markdown", content: "# Hi" });
    await vi.runAllTimersAsync().catch(() => {});
    b.emitOp({ op: "ready" });
    await Promise.resolve();
    await Promise.resolve();
    const p1 = b.sent[0];
    expect(p1).toBeDefined();
    b.emitOp({ op: "presented", generation: p1.generation, version: p1.version });
    expect(await first).toEqual({ id: p1.id, updated: false });

    const second = ctrl.show({
      artifact_id: p1.id,
      title: "Doc v2",
      kind: "markdown",
      content: "# Updated",
    });
    await Promise.resolve();
    const p2 = b.sent[1];
    expect(p2.updated).toBe(true);
    expect(p2.version).toBeGreaterThan(p1.version);
    b.emitOp({ op: "presented", generation: p2.generation, version: p2.version });
    expect(await second).toEqual({ id: p1.id, updated: true });
    ctrl.dispose();
  });

  it("validates open_link strictly against the active generation's https allowlist", async () => {
    const b = makeBridge();
    const openUrl = vi.fn(async () => {});
    const ctrl = createArtifactWindowController({
      presetId: null,
      rect: async () => ({ x: 532, y: 100, width: 436, height: 476, side: "right" }),
      bridge: b.bridge,
      openUrl,
    });

    const p = ctrl.show({
      title: "Links",
      kind: "markdown",
      content: "[good](https://example.com/ok) [bad](http://example.com/no)",
    });
    await Promise.resolve();
    await Promise.resolve();
    b.emitOp({ op: "ready" });
    await Promise.resolve();
    await Promise.resolve();
    const shown = b.sent[0];
    expect(shown).toBeDefined();
    b.emitOp({ op: "presented", generation: shown.generation, version: shown.version });
    await p;

    const goodId = shown.links[0]?.id;
    expect(shown.links).toHaveLength(1);
    expect(shown.links[0]?.url).toBe("https://example.com/ok");

    b.emitOp({ op: "open_link", generation: shown.generation + 9, version: shown.version, linkId: goodId });
    b.emitOp({ op: "open_link", generation: shown.generation, version: shown.version, linkId: "unknown" });
    expect(openUrl).not.toHaveBeenCalled();

    b.emitOp({ op: "open_link", generation: shown.generation, version: shown.version, linkId: goodId });
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://example.com/ok");
    ctrl.dispose();
  });

  it("returns error on create failure without leaking an open state", async () => {
    hoisted.state.failCreate = true;
    const b = makeBridge();
    const ctrl = createArtifactWindowController({
      presetId: null,
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      bridge: b.bridge,
      openUrl: vi.fn(),
    });
    expect(await ctrl.show({ title: "Fail", kind: "text", content: "oops" })).toEqual({
      error: "couldn't open artifact window",
    });
    expect(ctrl.isOpen()).toBe(false);
    ctrl.dispose();
  });

  it("ignores delayed close destruction from an older generation after reopening", async () => {
    const b = makeBridge();
    const ctrl = createArtifactWindowController({
      presetId: null,
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      bridge: b.bridge,
      openUrl: vi.fn(),
    });
    const first = ctrl.show({ title: "First", kind: "text", content: "one" });
    await Promise.resolve();
    await Promise.resolve();
    b.emitOp({ op: "ready" });
    await Promise.resolve();
    await Promise.resolve();
    const p1 = b.sent[0];
    expect(p1).toBeDefined();
    b.emitOp({ op: "presented", generation: p1.generation, version: p1.version });
    await first;

    // Start close exit, then immediately reopen before EXIT_MS passes.
    b.emitOp({ op: "close", generation: p1.generation });
    const second = ctrl.reopen();
    await Promise.resolve();
    const p2 = b.sent[1];
    b.emitOp({ op: "presented", generation: p2.generation, version: p2.version });
    await second;

    await vi.advanceTimersByTimeAsync(500);
    expect(ctrl.isOpen()).toBe(true);
    ctrl.dispose();
  });
});
