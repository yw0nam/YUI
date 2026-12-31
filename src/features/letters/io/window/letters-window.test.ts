// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ScreenRect } from "../../../../contract";
import type { LettersEnter, LettersOp } from "../bridge/letters-bridge";
import { createLettersWindowController } from "./letters-window";

const hoisted = vi.hoisted(() => {
  const state = {
    windows: new Map<string, FakeWin>(),
    created: [] as Array<Record<string, unknown>>,
    moveListeners: new Set<() => void>(),
    failShow: 0,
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
      width: 360,
      height: 300,
    },
    shown = true,
  ): FakeWin => {
    const win: FakeWin = {
      label,
      shown,
      destroyed: false,
      frame,
      show: vi.fn(async () => {
        if (state.failShow > 0) {
          state.failShow--;
          throw new Error("show failed");
        }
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
      const opts = payload?.options ?? {};
      hoisted.state.created.push(opts);
      const label = String(opts.label ?? "");
      hoisted.state.windows.set(
        label,
        hoisted.makeWin(
          label,
          {
            x: Number(opts.x ?? 532),
            y: Number(opts.y ?? 100),
            width: Number(opts.width ?? 360),
            height: Number(opts.height ?? 1),
          },
          opts.visible !== false,
        ),
      );
      return null;
    }
    return null;
  }),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => hoisted.makeWin("main", { x: 0, y: 0, width: 400, height: 600 }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(async (label: string) => hoisted.state.windows.get(label) ?? null),
  },
}));

function makeBridge() {
  const enters: LettersEnter[] = [];
  const leaves: number[] = [];
  const opListeners = new Set<(op: LettersOp) => void>();
  return {
    enters,
    leaves,
    emitOp(op: LettersOp) {
      for (const cb of [...opListeners]) cb(op);
    },
    bridge: {
      emitEnter: vi.fn((_target: string, at: LettersEnter) => {
        enters.push(at);
      }),
      emitLeave: vi.fn(() => {
        leaves.push(1);
      }),
      onOp: (cb: (op: LettersOp) => void) => {
        opListeners.add(cb);
        return () => opListeners.delete(cb);
      },
    },
  };
}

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

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

const inPlace = async (frame: ScreenRect, height: number): Promise<ScreenRect> => ({
  ...frame,
  height,
});

const lettersWin = () => hoisted.state.windows.get("letters")!;

async function openedFromMark(away?: ReturnType<typeof makeAway>) {
  const b = makeBridge();
  const rect = vi.fn(async (height: number) => ({
    x: 532,
    y: 100,
    width: 360,
    height,
    side: "right" as const,
  }));
  const ctrl = createLettersWindowController({
    presetId: null,
    rect,
    rectInPlace: inPlace,
    bridge: b.bridge,
    ...(away ? { away: away.source } : {}),
  });
  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();
  return { b, ctrl, rect };
}

beforeEach(() => {
  hoisted.state.windows.clear();
  hoisted.state.created.length = 0;
  hoisted.state.moveListeners.clear();
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens hidden, sizes and places the window to the reported height, shows it, then sends enter", async () => {
  const { b, ctrl } = await openedFromMark();

  expect(hoisted.state.created[0]).toMatchObject({
    label: "letters",
    url: "letters.html",
    focus: false,
    visible: false,
  });
  expect(lettersWin().shown).toBe(true);
  expect(lettersWin().frame).toEqual({ x: 532, y: 100, width: 360, height: 300 });
  expect(b.enters).toEqual([{ side: "right" }]);
  expect(ctrl.isOpen()).toBe(true);
  expect(ctrl.side()).toBe("right");
  ctrl.dispose();
});

it("sends leave on Step aside and enters again with resume when she returns", async () => {
  const away = makeAway(false);
  const { b, ctrl } = await openedFromMark(away);

  away.set(true);
  expect(b.leaves).toHaveLength(1);
  expect(ctrl.isOpen()).toBe(false);

  away.set(false);
  await flush();
  expect(b.enters).toEqual([{ side: "right" }, { side: "right", resume: true }]);
  expect(ctrl.isOpen()).toBe(true);
  ctrl.dispose();
});

it("sends enter again when the page reports ready again after a reload", async () => {
  const { b, ctrl } = await openedFromMark();

  b.emitOp({ op: "ready" });
  await flush();

  expect(b.enters).toEqual([{ side: "right" }, { side: "right" }]);
  ctrl.dispose();
});

it("opens and enters after a close that came before the window existed", async () => {
  const b = makeBridge();
  const rect = vi.fn(async (height: number) => ({
    x: 532,
    y: 100,
    width: 360,
    height,
    side: "right" as const,
  }));
  const ctrl = createLettersWindowController({
    presetId: null,
    rect,
    rectInPlace: inPlace,
    bridge: b.bridge,
  });

  ctrl.open();
  ctrl.close();
  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();

  expect(lettersWin()?.shown).toBe(true);
  expect(b.enters).toEqual([{ side: "right" }]);
  ctrl.dispose();
});

it("opens for a page that reports before the creation call returns", async () => {
  const b = makeBridge();
  const rect = async (height: number) => ({
    x: 532,
    y: 100,
    width: 368,
    height,
    side: "right" as const,
  });
  const ctrl = createLettersWindowController({
    presetId: null,
    rect,
    rectInPlace: inPlace,
    bridge: b.bridge,
  });

  ctrl.open();
  b.emitOp({ op: "height", px: 300 });
  b.emitOp({ op: "ready" });
  await flush();

  expect([lettersWin().shown, lettersWin().frame.height, b.enters]).toEqual([
    true,
    300,
    [{ side: "right" }],
  ]);
  ctrl.dispose();
});

it("opens again after the window fails to show", async () => {
  hoisted.state.failShow = 1;
  const b = makeBridge();
  const rect = vi.fn(async (height: number) => ({
    x: 532,
    y: 100,
    width: 368,
    height,
    side: "right" as const,
  }));
  const ctrl = createLettersWindowController({
    presetId: null,
    rect,
    rectInPlace: inPlace,
    bridge: b.bridge,
  });

  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();
  expect([lettersWin(), b.enters]).toEqual([undefined, []]);

  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();
  expect(lettersWin()?.shown).toBe(true);
  expect(b.enters).toEqual([{ side: "right" }]);
  ctrl.dispose();
});

it("enters when she returns from a Step aside that began before the window showed", async () => {
  const away = makeAway(true);
  const { b, ctrl } = await openedFromMark(away);

  await vi.advanceTimersByTimeAsync(60_000);
  away.set(false);
  await flush();

  expect(b.enters).toEqual([{ side: "right" }]);
  expect(ctrl.isOpen()).toBe(true);
  ctrl.dispose();
});

it("opens again after a page that never reports", async () => {
  const b = makeBridge();
  const ctrl = createLettersWindowController({
    presetId: null,
    rect: async (height) => ({ x: 532, y: 100, width: 368, height, side: "right" }),
    rectInPlace: inPlace,
    bridge: b.bridge,
  });
  ctrl.open();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(lettersWin()).toBeUndefined();

  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();

  expect(b.enters).toEqual([{ side: "right" }]);
  ctrl.dispose();
});

it("keeps a dragged window where the user left it when she returns from Step aside", async () => {
  const away = makeAway(false);
  const { b, ctrl } = await openedFromMark(away);
  lettersWin().frame.x = 300;
  lettersWin().frame.y = 150;

  away.set(true);
  lettersWin().shown = false;
  away.set(false);
  await flush();

  expect(lettersWin().frame).toEqual({ x: 300, y: 150, width: 360, height: 300 });
  expect(lettersWin().shown).toBe(true);
  expect(ctrl.isOpen()).toBe(true);
  expect(b.enters.at(-1)).toEqual({ side: "right", resume: true });
  ctrl.dispose();
});

it("sends leave and destroys the window after the exit, and an open during the exit keeps it and enters", async () => {
  const { b, ctrl } = await openedFromMark();
  const win = lettersWin();

  ctrl.close();
  expect(b.leaves).toHaveLength(1);
  expect(ctrl.isOpen()).toBe(false);
  await vi.advanceTimersByTimeAsync(100);
  await flush();
  expect(win.destroyed).toBe(false);

  ctrl.open();
  await flush();
  expect(win.destroyed).toBe(false);
  expect(ctrl.isOpen()).toBe(true);
  expect(b.enters).toEqual([{ side: "right" }, { side: "right" }]);
  await vi.advanceTimersByTimeAsync(200);
  await flush();
  expect(win.destroyed).toBe(false);

  ctrl.close();
  expect(b.leaves).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(140);
  await flush();
  expect(win.destroyed).toBe(true);
  expect(lettersWin()).toBeUndefined();
  ctrl.dispose();
});

it("moves an undragged window when she moves, and leaves a dragged one where it is", async () => {
  const b = makeBridge();
  let at = { x: 532, y: 100 };
  const rect = vi.fn(async (height: number) => ({
    ...at,
    width: 360,
    height,
    side: "right" as const,
  }));
  const ctrl = createLettersWindowController({
    presetId: null,
    rect,
    rectInPlace: inPlace,
    bridge: b.bridge,
  });
  ctrl.open();
  await flush();
  b.emitOp({ op: "ready" });
  b.emitOp({ op: "height", px: 300 });
  await flush();
  at = { x: 700, y: 200 };
  for (const cb of [...hoisted.state.moveListeners]) cb();
  await flush();
  expect(lettersWin()?.frame).toEqual({ x: 700, y: 200, width: 360, height: 300 });

  lettersWin().frame.x = 300;
  lettersWin().frame.y = 150;
  at = { x: 800, y: 250 };
  for (const cb of [...hoisted.state.moveListeners]) cb();
  await flush();
  expect(lettersWin()?.frame).toEqual({ x: 300, y: 150, width: 360, height: 300 });
  ctrl.dispose();
});
