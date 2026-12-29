// @vitest-environment jsdom
import { emitTo } from "@tauri-apps/api/event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createLettersStore, type Letter } from "../../../../settings/letters/letters-store";
import { wirePetLetters } from "./wire-pet-letters";

const hoisted = vi.hoisted(() => {
  const state = {
    windows: new Map<string, FakeWin>(),
    ownListeners: new Map<string, Set<(event: { payload: unknown }) => void>>(),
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
    frame: { x: number; y: number; width: number; height: number },
    shown = true,
  ): FakeWin => {
    const win: FakeWin = {
      label,
      shown,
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
      onMoved: vi.fn(async () => () => {}),
      outerPosition: vi.fn(async () => ({ x: win.frame.x, y: win.frame.y })),
      outerSize: vi.fn(async () => ({ width: win.frame.width, height: win.frame.height })),
      setPosition: vi.fn(async (pos: { x: number; y: number }) => {
        win.frame.x = pos.x;
        win.frame.y = pos.y;
      }),
      setSize: vi.fn(async (size: { width: number; height: number }) => {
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
      const label = String(opts.label ?? "");
      hoisted.state.windows.set(
        label,
        hoisted.makeWin(
          label,
          {
            x: Number(opts.x ?? 612),
            y: Number(opts.y ?? 120),
            width: Number(opts.width ?? 360),
            height: Number(opts.height ?? 1),
          },
          opts.visible !== false,
        ),
      );
    }
    return null;
  }),
}));

const monitor = {
  name: "one",
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 1920, height: 1080 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
};

vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: async () => [monitor],
  primaryMonitor: async () => monitor,
  getCurrentWindow: () => hoisted.makeWin("pet", { x: 200, y: 120, width: 400, height: 600 }),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: vi.fn(async (label: string) => hoisted.state.windows.get(label) ?? null),
  },
  getCurrentWebviewWindow: () => ({
    label: "pet",
    listen: (name: string, cb: (event: { payload: unknown }) => void) => {
      const set = hoisted.state.ownListeners.get(name) ?? new Set();
      hoisted.state.ownListeners.set(name, set);
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
  }),
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(async () => {}),
  emitTo: vi.fn(async () => {}),
}));

const deliver = (op: unknown): void => {
  const envelope = { __preset: "default", __src: "letters-page", __kind: "letters", payload: op };
  for (const cb of hoisted.state.ownListeners.get("yui://letters-op") ?? [])
    cb({ payload: envelope });
};

const settle = async (ticks = 6): Promise<void> => {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let active: ReturnType<typeof wirePetLetters> | null = null;

beforeEach(() => {
  hoisted.state.windows.clear();
  hoisted.state.ownListeners.clear();
  localStorage.clear();
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  vi.stubGlobal("navigator", { platform: "Linux" });
});

afterEach(() => {
  active?.dispose();
  active = null;
  vi.unstubAllGlobals();
});

it("removes a thrown letter and calls onThrown once with it, and neither for an older written_at", async () => {
  const store = createLettersStore();
  const letter = store.write({ text: "a walk" }, 1000) as Letter;
  const thrown: Letter[] = [];
  const wire = wirePetLetters({
    presetId: null,
    letters: store,
    name: () => "Yui",
    now: () => 5000,
    onThrown: (letter) => thrown.push(letter),
    openThings: vi.fn(),
  });
  active = wire;
  await settle();

  deliver({ op: "throw_away", id: letter.id, written_at: 999 });
  expect(store.open()).toEqual([letter]);
  expect(thrown).toEqual([]);

  deliver({ op: "throw_away", id: letter.id, written_at: 1000 });
  expect(store.open()).toEqual([]);
  expect(thrown).toEqual([letter]);
});

it("ignores read before enter, marks the letter read once shown, and closes before opening Things to do", async () => {
  const store = createLettersStore();
  const letter = store.write({ text: "a walk" }, 1000) as Letter;
  const openWhileClosed: boolean[] = [];
  let wire!: ReturnType<typeof wirePetLetters>;
  wire = wirePetLetters({
    presetId: null,
    letters: store,
    name: () => "Yui",
    now: () => 5000,
    onThrown: vi.fn(),
    openThings: () => {
      openWhileClosed.push(wire.isOpen());
    },
  });
  active = wire;
  await settle();

  deliver({ op: "read", id: letter.id, written_at: 1000 });
  expect(store.open()).toMatchObject([{ read_at: null }]);

  wire.open();
  await settle();
  deliver({ op: "ready" });
  deliver({ op: "height", px: 300 });
  await settle();

  expect(wire.isOpen()).toBe(true);
  deliver({ op: "read", id: letter.id, written_at: 1000 });
  expect(store.open()).toMatchObject([{ read_at: 5000 }]);

  deliver({ op: "open_things" });
  expect(openWhileClosed).toEqual([false]);
  expect(wire.isOpen()).toBe(false);
});

it("sends her name with each enter, as it is at that moment", async () => {
  let name = "Yui";
  const wire = wirePetLetters({
    presetId: null,
    letters: createLettersStore(),
    name: () => name,
    onThrown: vi.fn(),
    openThings: vi.fn(),
  });
  active = wire;
  const entered = () =>
    vi
      .mocked(emitTo)
      .mock.calls.filter(([, event]) => event === "yui://letters-enter")
      .map(([, , sent]) => (sent as { payload: { name?: string } }).payload.name);

  wire.open();
  await settle();
  deliver({ op: "ready" });
  deliver({ op: "height", px: 300 });
  await settle();
  name = "Haneul";
  wire.open();
  await settle();

  expect(entered()).toEqual(["Yui", "Haneul"]);
});
