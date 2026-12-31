// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenRect } from "../../../../contract";
import type { ArtifactKind } from "../artifact-types";
import type { ArtifactOp, ArtifactPayload } from "../bridge/artifact-bridge";
import { createArtifactWindowController } from "./artifact-window";

const hoisted = vi.hoisted(() => {
  const state = {
    tauri: true,
    windows: new Map<string, FakeWin>(),
    failCreate: false,
    moveFails: 0,
    created: [] as Array<Record<string, unknown>>,
    moveListeners: new Set<() => void>(),
  };
  interface FakeWin {
    label: string;
    shown: boolean;
    destroyed: boolean;
    frame: { x: number; y: number; width: number; height: number };
    show: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    once: ReturnType<typeof vi.fn>;
    onMoved: ReturnType<typeof vi.fn>;
    onResized: ReturnType<typeof vi.fn>;
    outerPosition: ReturnType<typeof vi.fn>;
    outerSize: ReturnType<typeof vi.fn>;
    setPosition: ReturnType<typeof vi.fn>;
    setSize: ReturnType<typeof vi.fn>;
    scaleFactor: ReturnType<typeof vi.fn>;
  }
  const makeWin = (
    label: string,
    frame: { x: number; y: number; width: number; height: number } = {
      x: 532,
      y: 100,
      width: 436,
      height: 476,
    },
  ): FakeWin => {
    const win: FakeWin = {
      label,
      shown: true,
      destroyed: false,
      frame,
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
        if (state.moveFails > 0) {
          state.moveFails--;
          throw new Error("listen refused");
        }
        state.moveListeners.add(cb);
        return () => {
          state.moveListeners.delete(cb);
        };
      }),
      onResized: vi.fn(async () => () => {}),
      outerPosition: vi.fn(async () => ({ x: win.frame.x, y: win.frame.y })),
      outerSize: vi.fn(async () => ({ width: win.frame.width, height: win.frame.height })),
      setPosition: vi.fn(async (pos: { x: number; y: number }) => {
        win.frame.x = pos.x;
        win.frame.y = pos.y;
      }),
      setSize: vi.fn(async (size: { width: number; height: number }) => {
        // macOS keeps a visible window's top and a hidden window's bottom.
        if (!win.shown) win.frame.y += win.frame.height - size.height;
        win.frame.width = size.width;
        win.frame.height = size.height;
      }),
      scaleFactor: vi.fn(async () => 1),
    };
    return win;
  };
  return { state, makeWin };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, payload?: { options?: Record<string, unknown> }) => {
    if (cmd === "create_app_window") {
      if (hoisted.state.failCreate) throw new Error("os refused");
      const opts = payload?.options ?? {};
      hoisted.state.created.push(opts);
      const label = String(opts.label ?? "");
      hoisted.state.windows.set(
        label,
        hoisted.makeWin(label, {
          x: Number(opts.x ?? 532),
          y: Number(opts.y ?? 100),
          width: Number(opts.width ?? 436),
          height: Number(opts.height ?? 476),
        }),
      );
      return null;
    }
    return { x: 532, y: 100, width: 436, height: 476 };
  }),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => hoisted.makeWin("main"),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(async (label: string) => hoisted.state.windows.get(label) ?? null),
  },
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

const rectFor = (kind: ArtifactKind, at = { x: 532, y: 100 }) => ({
  ...at,
  width: 436,
  height: kind === "html" ? 576 : 476,
  side: "right" as const,
});

const inPlaceFor = async (kind: ArtifactKind, frame: ScreenRect): Promise<ScreenRect> => ({
  ...frame,
  height: kind === "html" ? 576 : 476,
});

/** Her Step aside state, switched by the test. */
function makeAway(hidden: boolean) {
  const listeners = new Set<(h: boolean) => void>();
  return {
    set(next: boolean) {
      hidden = next;
      for (const cb of [...listeners]) cb(next);
    },
    source: {
      get: () => hidden,
      subscribe: (cb: (h: boolean) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    },
  };
}

const artifactWin = () => hoisted.state.windows.get("artifact")!;

describe("createArtifactWindowController", () => {
  beforeEach(async () => {
    hoisted.state.tauri = true;
    hoisted.state.windows.clear();
    hoisted.state.failCreate = false;
    hoisted.state.moveFails = 0;
    hoisted.state.created.length = 0;
    hoisted.state.moveListeners.clear();
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.useFakeTimers();
    await Promise.all([
      import("@tauri-apps/api/core"),
      import("@tauri-apps/api/window"),
      import("@tauri-apps/api/webviewWindow"),
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("opens non-always-on-top, waits for presented ack, and reports shown/updated", async () => {
    const b = makeBridge();
    const openUrl = vi.fn(async () => {});
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect: async () => ({ x: 532, y: 100, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl,
    });

    const flush = async () => {
      await vi.advanceTimersByTimeAsync(0);
    };
    const first = ctrl.show({ title: "Doc", kind: "markdown", content: "# Hi" });
    await flush();
    b.emitOp({ op: "ready" });
    await flush();
    const p1 = b.sent[0];
    expect(hoisted.state.created[0]).toMatchObject({
      label: "artifact",
      url: "artifact.html",
      alwaysOnTop: false,
      focus: false,
    });
    expect(p1).toBeDefined();
    b.emitOp({ op: "presented", generation: p1.generation, version: p1.version });
    expect(await first).toEqual({ id: p1.id, updated: false });

    const second = ctrl.show({
      artifact_id: p1.id,
      title: "Doc v2",
      kind: "markdown",
      content: "# Updated",
    });
    await flush();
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
      name: () => "Haneul",
      rect: async () => ({ x: 532, y: 100, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl,
    });

    const flush = async () => {
      await vi.advanceTimersByTimeAsync(0);
    };
    const p = ctrl.show({
      title: "Links",
      kind: "markdown",
      content: "[good](https://example.com/ok) [bad](http://example.com/no)",
    });
    await flush();
    b.emitOp({ op: "ready" });
    await flush();
    const shown = b.sent[0];
    expect(shown).toBeDefined();
    b.emitOp({ op: "presented", generation: shown.generation, version: shown.version });
    await p;

    const goodId = shown.links[0]?.id;
    expect(shown.links).toHaveLength(1);
    expect(shown.links[0]?.url).toBe("https://example.com/ok");

    b.emitOp({
      op: "open_link",
      generation: shown.generation + 9,
      version: shown.version,
      linkId: goodId,
    });
    b.emitOp({
      op: "open_link",
      generation: shown.generation,
      version: shown.version,
      linkId: "unknown",
    });
    expect(openUrl).not.toHaveBeenCalled();

    b.emitOp({
      op: "open_link",
      generation: shown.generation,
      version: shown.version,
      linkId: goodId,
    });
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://example.com/ok");
    ctrl.dispose();
  });

  it("returns error on create failure without leaking an open state", async () => {
    hoisted.state.failCreate = true;
    const b = makeBridge();
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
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
    let name = "Haneul";
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => name,
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(),
    });
    const flush = async () => {
      await vi.advanceTimersByTimeAsync(0);
    };
    const first = ctrl.show({ title: "First", kind: "text", content: "one" });
    await flush();
    b.emitOp({ op: "ready" });
    await flush();
    const p1 = b.sent[0];
    expect(hoisted.state.created[0]).toMatchObject({
      label: "artifact",
      url: "artifact.html",
      alwaysOnTop: false,
      focus: false,
    });
    expect(p1).toBeDefined();
    b.emitOp({ op: "presented", generation: p1.generation, version: p1.version });
    await first;

    // Start close exit, then immediately reopen before EXIT_MS passes.
    b.emitOp({ op: "close", generation: p1.generation });
    name = "Mina";
    const second = ctrl.reopen();
    await flush();
    const p2 = b.sent[1];
    expect(b.sent.map((p) => p.name)).toEqual(["Haneul", "Mina"]);
    b.emitOp({ op: "presented", generation: p2.generation, version: p2.version });
    await second;

    await vi.advanceTimersByTimeAsync(500);
    expect(ctrl.isOpen()).toBe(true);
    ctrl.dispose();
  });

  it("restores a sheet presented while away when step aside resumes", async () => {
    const b = makeBridge();
    let hidden = true;
    const awayListeners = new Set<(h: boolean) => void>();
    const states: Array<{ last: { id: string; title: string } | null; open: boolean }> = [];
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(),
      away: {
        get: () => hidden,
        subscribe: (cb) => {
          awayListeners.add(cb);
          return () => awayListeners.delete(cb);
        },
      },
    });
    ctrl.onState((s) => states.push(s));

    const p = ctrl.show({ title: "While Away", kind: "text", content: "secret note" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    const payload = b.sent[0];
    b.emitOp({ op: "presented", generation: payload.generation, version: payload.version });
    expect(await p).toEqual({ id: payload.id, updated: false });
    expect(ctrl.isOpen()).toBe(false);

    // Resume from Step aside: native win.show() runs and emits enter.
    hidden = false;
    for (const cb of [...awayListeners]) cb(false);
    await vi.advanceTimersByTimeAsync(0);
    const win = hoisted.state.windows.get("artifact");
    expect(win?.show).toHaveBeenCalledTimes(1);
    expect(b.enters).toHaveLength(1);
    expect(ctrl.isOpen()).toBe(true);
    ctrl.dispose();
  });

  it("preserves an already-open sheet on update timeout and reports supersession clearly", async () => {
    const b = makeBridge();
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect: async () => ({ x: 0, y: 0, width: 436, height: 476, side: "right" }),
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(),
    });
    const first = ctrl.show({ title: "One", kind: "text", content: "one" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    const p1 = b.sent[0];
    b.emitOp({ op: "presented", generation: p1.generation, version: p1.version });
    await first;

    const slow = ctrl.show({ artifact_id: p1.id, title: "Two", kind: "text", content: "two" });
    await vi.advanceTimersByTimeAsync(5_001);
    expect(await slow).toEqual({ error: "artifact update timed out" });
    expect(ctrl.isOpen()).toBe(true);

    const a = ctrl.show({ artifact_id: p1.id, title: "A", kind: "text", content: "a" });
    const c = ctrl.show({ artifact_id: p1.id, title: "B", kind: "text", content: "b" });
    expect(await a).toEqual({ error: "superseded by a newer artifact" });
    await vi.advanceTimersByTimeAsync(0);
    const latest = b.sent.at(-1)!;
    b.emitOp({ op: "presented", generation: latest.generation, version: latest.version });
    expect(await c).toEqual({ id: p1.id, updated: true });

    ctrl.clearHistory();
    expect(await ctrl.reopen()).toEqual({ error: "no recent artifact" });
    ctrl.dispose();
  });

  it("sizes the window for the kind, again when an update changes the kind", async () => {
    const b = makeBridge();
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
    });
    const first = ctrl.show({
      artifact_id: "r",
      title: "Day",
      kind: "html",
      content: '<a href="https://example.com/ok">more</a>',
    });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;
    expect(hoisted.state.created[0]).toMatchObject({ width: 436, height: 576 });
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 576 });
    expect(b.sent[0].links).toEqual([{ id: "l0", url: "https://example.com/ok" }]);

    void ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 476 });
    ctrl.dispose();
  });

  it("sizes the window for the new kind when a report arrives while the last one is closing", async () => {
    const b = makeBridge();
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
    });
    const first = ctrl.show({ title: "Notes", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 476 });

    ctrl.close();
    void ctrl.show({ title: "Day", kind: "html", content: "<p>Hi</p>" });
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 576 });
    ctrl.dispose();
  });

  it("keeps the new kind's height and keeps following after it arrived while she was away", async () => {
    const b = makeBridge();
    let hidden = false;
    const awayListeners = new Set<(h: boolean) => void>();
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
      away: {
        get: () => hidden,
        subscribe: (cb) => {
          awayListeners.add(cb);
          return () => awayListeners.delete(cb);
        },
      },
    });
    const first = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 476 });

    hidden = true;
    artifactWin().shown = false;
    for (const cb of [...awayListeners]) cb(true);
    const report = ctrl.show({
      artifact_id: "r",
      title: "Day",
      kind: "html",
      content: "<p>Hi</p>",
    });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[1].generation, version: b.sent[1].version });
    await report;
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 476 });

    hidden = false;
    for (const cb of [...awayListeners]) cb(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 576 });

    rect.mockImplementation(async (kind: ArtifactKind) => rectFor(kind, { x: 700, y: 200 }));
    for (const cb of [...hoisted.state.moveListeners]) cb();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 700, y: 200, width: 436, height: 576 });
    ctrl.dispose();
  });

  it.each([
    ["she has moved since", true, true],
    ["nothing has noticed the drag yet", false, true],
    ["the window is hidden", false, false],
  ])("keeps a dragged window's top-left when the new kind is taller and %s", async (_name, petMoves, visible) => {
    const b = makeBridge();
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
    });
    const first = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;
    artifactWin().frame.x = 300;
    artifactWin().frame.y = 150;
    artifactWin().shown = visible;
    if (petMoves) for (const cb of [...hoisted.state.moveListeners]) cb();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 300, y: 150, width: 436, height: 476 });

    void ctrl.show({ artifact_id: "r", title: "Day", kind: "html", content: "<p>Hi</p>" });
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 300, y: 150, width: 436, height: 576 });
    ctrl.dispose();
  });

  it("does not move a closing window when a new kind arrives before the resize runs", async () => {
    const b = makeBridge();
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
    });
    const first = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;

    void ctrl.show({ artifact_id: "r", title: "Day", kind: "html", content: "<p>Hi</p>" });
    ctrl.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 476 });
    ctrl.dispose();
  });

  it("gives a report its height when it is shown again while the interrupted resize closes", async () => {
    const b = makeBridge();
    let release = (): void => {};
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
    });
    const first = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;

    rect.mockImplementationOnce(async (kind) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return rectFor(kind);
    });
    const report = { artifact_id: "r", title: "Day", kind: "html", content: "<p>Hi</p>" } as const;
    void ctrl.show(report);
    await vi.advanceTimersByTimeAsync(0);
    ctrl.close();
    release();
    await vi.advanceTimersByTimeAsync(0);
    void ctrl.show(report);
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 532, y: 100, width: 436, height: 576 });
    ctrl.dispose();
  });

  it.each([
    "after it presented",
    "before it presented",
    "just as it presents",
  ])("shows a window created while she was away, and it follows her, when she returns %s", async (returns) => {
    const b = makeBridge();
    const away = makeAway(true);
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
      away: away.source,
    });
    const shown = ctrl.show({ title: "Day", kind: "html", content: "<p>Hi</p>" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    const present = () =>
      b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    if (returns === "after it presented") present();
    away.set(false);
    if (returns === "before it presented") await vi.advanceTimersByTimeAsync(0);
    if (returns !== "after it presented") present();
    await shown;
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().shown).toBe(true);
    expect(b.enters).toEqual([{ side: "right" }]);
    expect(ctrl.isOpen()).toBe(true);

    rect.mockImplementation(async (kind: ArtifactKind) => rectFor(kind, { x: 700, y: 200 }));
    for (const cb of [...hoisted.state.moveListeners]) cb();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 700, y: 200, width: 436, height: 576 });
    ctrl.dispose();
  });

  describe("while her return is still being carried out", () => {
    async function presentedWhileAway() {
      const b = makeBridge();
      const away = makeAway(true);
      const ctrl = createArtifactWindowController({
        presetId: null,
        name: () => "Haneul",
        rect: async (kind) => rectFor(kind),
        rectInPlace: async (kind, frame) => ({ ...(await inPlaceFor(kind, frame)), x: 0 }),
        bridge: b.bridge,
        openUrl: vi.fn(async () => {}),
        away: away.source,
      });
      const present = () => {
        const { generation, version } = b.sent[b.sent.length - 1];
        b.emitOp({ op: "presented", generation, version });
      };
      const show = () => ctrl.show({ title: "Day", kind: "html", content: "<p>Hi</p>" });
      const first = show();
      await vi.advanceTimersByTimeAsync(0);
      b.emitOp({ op: "ready" });
      await vi.advanceTimersByTimeAsync(0);
      return { b, away, ctrl, present, show, first };
    }

    it("still enters the page when a second artifact arrives", async () => {
      const { b, away, ctrl, present, show, first } = await presentedWhileAway();
      present();
      await first;
      away.set(false);
      const second = show();
      await vi.advanceTimersByTimeAsync(0);
      present();
      await second;
      expect(artifactWin().shown).toBe(true);
      expect(b.enters).toEqual([{ side: "right" }]);
      ctrl.dispose();
    });

    it("does not show a window that is closed before it presented", async () => {
      const { away, ctrl, first } = await presentedWhileAway();
      const win = artifactWin();
      away.set(false);
      ctrl.close();
      await vi.advanceTimersByTimeAsync(0);
      expect(await first).toHaveProperty("error");
      expect(win.show).not.toHaveBeenCalled();
      expect(win.destroyed).toBe(true);
      ctrl.dispose();
    });

    it("does not enter the page when she leaves again", async () => {
      const { b, away, ctrl, present, first } = await presentedWhileAway();
      present();
      await first;
      artifactWin().show.mockImplementationOnce(async () => away.set(true));
      away.set(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(b.enters).toEqual([]);
      expect(ctrl.isOpen()).toBe(false);
      ctrl.dispose();
    });

    it("leaves a window the user dragged partly off screen where it is", async () => {
      const { away, ctrl, present, first } = await presentedWhileAway();
      present();
      await first;
      Object.assign(artifactWin().frame, { x: -200, y: 300 });
      away.set(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(artifactWin().shown).toBe(true);
      expect(artifactWin().frame).toEqual({ x: -200, y: 300, width: 436, height: 576 });
      ctrl.dispose();
    });
  });

  it("carries the side she moved to when Step aside returns", async () => {
    const b = makeBridge();
    const away = makeAway(false);
    const rect = vi.fn(
      async (kind: ArtifactKind): Promise<ScreenRect & { side: "left" | "right" }> => rectFor(kind),
    );
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
      away: away.source,
    });
    const shown = ctrl.show({ title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await shown;
    expect(b.enters).toEqual([{ side: "right" }]);

    rect.mockImplementation(async (kind: ArtifactKind) => ({
      ...rectFor(kind, { x: 200, y: 100 }),
      side: "left" as const,
    }));
    for (const cb of [...hoisted.state.moveListeners]) cb();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame.x).toBe(200);

    artifactWin().frame.x = 300;
    artifactWin().frame.y = 150;
    away.set(true);
    away.set(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(b.enters.at(-1)).toEqual({ side: "left" });
    ctrl.dispose();
  });

  it("keeps a dragged window's new height when Step aside starts before the in-place rect arrives", async () => {
    const b = makeBridge();
    const away = makeAway(false);
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    let release = (): void => {};
    const rectInPlace = vi.fn(async (kind: ArtifactKind, frame: ScreenRect) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { ...frame, height: kind === "html" ? 576 : 476 };
    });
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
      away: away.source,
    });
    const first = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await first;
    artifactWin().frame.x = 300;
    artifactWin().frame.y = 150;

    const second = ctrl.show({
      artifact_id: "r",
      title: "Day",
      kind: "html",
      content: "<p>Hi</p>",
    });
    await vi.advanceTimersByTimeAsync(0);
    away.set(true);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 300, y: 150, width: 436, height: 576 });
    const last = b.sent.at(-1)!;
    b.emitOp({ op: "presented", generation: last.generation, version: last.version });
    await second;
    ctrl.dispose();
  });

  it("tries a failed pet-move subscription again", async () => {
    hoisted.state.moveFails = 1;
    const b = makeBridge();
    const away = makeAway(false);
    const rect = vi.fn(async (kind: ArtifactKind) => rectFor(kind));
    const ctrl = createArtifactWindowController({
      presetId: null,
      name: () => "Haneul",
      rect,
      rectInPlace: inPlaceFor,
      bridge: b.bridge,
      openUrl: vi.fn(async () => {}),
      away: away.source,
    });
    const shown = ctrl.show({ artifact_id: "r", title: "Day", kind: "markdown", content: "Hi" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    b.emitOp({ op: "presented", generation: b.sent[0].generation, version: b.sent[0].version });
    await shown;
    expect(hoisted.state.moveListeners.size).toBe(0);

    away.set(true);
    away.set(false);
    await vi.advanceTimersByTimeAsync(0);

    rect.mockImplementation(async (kind: ArtifactKind) => rectFor(kind, { x: 700, y: 200 }));
    for (const cb of [...hoisted.state.moveListeners]) cb();
    await vi.advanceTimersByTimeAsync(0);
    expect(artifactWin().frame).toEqual({ x: 700, y: 200, width: 436, height: 476 });
    ctrl.dispose();
  });
});
