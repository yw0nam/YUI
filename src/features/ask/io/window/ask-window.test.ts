import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskOp } from "../bridge/ask-bridge";

const mocks = vi.hoisted(() => ({
  created: [] as string[],
  reportWindow: false,
  destroyed: [] as string[],
  shows: [] as string[],
  hides: [] as string[],
  onCreated: [] as Array<() => void>,
  errors: [] as Array<(event: { payload: unknown }) => void>,
  position: { x: 0, y: 0 },
  sizes: [] as Array<{ width: number; height: number }>,
  positions: [] as Array<{ x: number; y: number }>,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class {
    constructor(label: string, options?: { x?: number; y?: number }) {
      mocks.created.push(label);
      mocks.position = { x: options?.x ?? 0, y: options?.y ?? 0 };
    }

    static getByLabel(label: string) {
      return Promise.resolve(
        mocks.reportWindow
          ? {
              destroy: async () => {
                mocks.destroyed.push(label);
              },
              show: async () => {
                mocks.shows.push(label);
              },
              hide: async () => {
                mocks.hides.push(label);
              },
              setSize: async (size: { width: number; height: number }) => {
                mocks.sizes.push({ width: size.width, height: size.height });
              },
              setPosition: async (position: { x: number; y: number }) => {
                mocks.positions.push({ x: position.x, y: position.y });
                mocks.position = { x: position.x, y: position.y };
              },
              outerPosition: async () => ({ ...mocks.position }),
              outerSize: async () => ({ width: 458, height: 1 }),
              scaleFactor: async () => 1,
            }
          : null,
      );
    }
    once(event: string, cb: (event: { payload: unknown }) => void) {
      if (event === "tauri://error") mocks.errors.push(cb);
      if (event === "tauri://created") mocks.onCreated.push(() => cb({ payload: undefined }));
      return Promise.resolve(() => {});
    }
    destroy() {
      return Promise.resolve();
    }
    hide() {
      mocks.hides.push("created");
      return Promise.resolve();
    }
  },
}));

import { createAskWindowController } from "./ask-window";

beforeEach(() => {
  vi.stubGlobal("navigator", { platform: "Linux" });
});

afterEach(() => {
  vi.useRealTimers();
  mocks.reportWindow = false;
  mocks.destroyed.length = 0;
  mocks.shows.length = 0;
  mocks.hides.length = 0;
  vi.unstubAllGlobals();
  mocks.created.length = 0;
  mocks.onCreated.length = 0;
  mocks.errors.length = 0;
  mocks.position = { x: 0, y: 0 };
  mocks.sizes.length = 0;
  mocks.positions.length = 0;
});

it("reports a failed open to its listeners and leaves the window closed", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "right" }),
    bridge: { emitFrames: vi.fn(), emitEnter: vi.fn(), onOp: () => () => {} },
  });
  const shown: boolean[] = [];
  const off = controller.onShown((next) => shown.push(next));

  controller.send({ frames: [], name: "Rin" });
  await vi.waitFor(() => expect(mocks.errors).toHaveLength(1));
  mocks.errors[0]!({ payload: "spawn failed" });
  await vi.waitFor(() => expect(shown).toEqual([false]));

  expect(controller.isOpen()).toBe(false);
  off();
  controller.dispose();
});

it("resolves the side of her the window will sit on before it opens, and keeps it", async () => {
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "left" }),
    bridge: { emitFrames: vi.fn(), emitEnter: vi.fn(), onOp: () => () => {} },
  });

  expect(await controller.resolveSide()).toBe("left");
  expect(controller.side()).toBe("left");
  controller.dispose();
});

it("creates the Ask window before sending any cards, then delivers them once ready", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const frames = vi.fn();
  const ops = new Set<(op: AskOp) => void>();
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "right" }),
    bridge: {
      emitFrames: frames,
      emitEnter: vi.fn(),
      onOp: (cb) => {
        ops.add(cb);
        return () => ops.delete(cb);
      },
    },
  });
  const cards = {
    frames: [
      {
        type: "ask" as const,
        ask: {
          ask_id: "a1",
          questions: [{ id: "q1", prompt: "Which folder?", choices: [], text: true }],
        },
      },
    ],
    name: "Rin",
  };

  controller.prepare();
  await vi.waitFor(() => expect(mocks.created).toEqual(["ask"]));
  mocks.onCreated[0]!();
  controller.send(cards);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(frames.mock.calls).toEqual([]);
  for (const op of ops) op({ op: "ready" });
  await vi.waitFor(() => expect(frames.mock.calls).toEqual([["ask", cards]]));
  expect(mocks.created).toEqual(["ask"]);
  controller.dispose();
});

it("destroys a prepared webview when the native creation event never arrives", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  vi.useFakeTimers();
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "right" }),
    bridge: { emitFrames: vi.fn(), emitEnter: vi.fn(), onOp: () => () => {} },
  });

  controller.prepare();
  await vi.waitFor(() => expect(mocks.created).toEqual(["ask"]));
  mocks.reportWindow = true;
  controller.close();
  await vi.advanceTimersByTimeAsync(2000);

  expect(mocks.destroyed).toEqual(["ask"]);
  controller.dispose();
});

it("keeps a dragged Ask window where the user put it, and re-places one still on its spot", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  let spot = { x: 100, y: 50 };
  const controller = createAskWindowController({
    presetId: null,
    rect: async (height) => ({ ...spot, width: 458, height, side: "left" }),
    bridge: { emitFrames: vi.fn(), emitEnter: vi.fn(), onOp: () => () => {} },
  });

  controller.prepare();
  await vi.waitFor(() => expect(mocks.created).toEqual(["ask"]));
  mocks.reportWindow = true;
  mocks.onCreated[0]!();

  // The first size of an open places the window and takes the spot it really landed on.
  controller.resize(300);
  await vi.waitFor(() => expect(mocks.positions).toEqual([{ x: 100, y: 50 }]));
  expect(mocks.sizes).toEqual([{ width: 458, height: 300 }]);

  // The user drags the window away from the spot the controller placed it at.
  mocks.position = { x: 700, y: 400 };
  controller.resize(200);
  await vi.waitFor(() =>
    expect(mocks.sizes).toEqual([
      { width: 458, height: 300 },
      { width: 458, height: 200 },
    ]),
  );
  expect(mocks.positions).toEqual([{ x: 100, y: 50 }]);

  // Back on the placed spot, a later height change moves it beside her again.
  spot = { x: 120, y: 60 };
  mocks.position = { x: 100, y: 50 };
  controller.resize(100);
  await vi.waitFor(() =>
    expect(mocks.positions).toEqual([
      { x: 100, y: 50 },
      { x: 120, y: 60 },
    ]),
  );
  expect(mocks.sizes).toHaveLength(3);

  controller.dispose();
});

it("shows a card that arrived while she was away, with its entrance, on Resume", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  let away: ((hidden: boolean) => void) | undefined;
  let hidden = true;
  const enter = vi.fn();
  const ops = new Set<(op: AskOp) => void>();
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "right" }),
    bridge: {
      emitFrames: vi.fn(),
      emitEnter: enter,
      onOp: (cb) => {
        ops.add(cb);
        return () => ops.delete(cb);
      },
    },
    away: {
      get: () => hidden,
      subscribe: (cb) => {
        away = cb;
        return () => {
          away = undefined;
        };
      },
    },
  });
  const cards = {
    frames: [
      {
        type: "ask" as const,
        ask: { ask_id: "a1", questions: [] },
      },
    ],
    name: "Rin",
  };

  controller.prepare();
  await vi.waitFor(() => expect(mocks.created).toEqual(["ask"]));
  mocks.reportWindow = true;
  mocks.onCreated[0]!();
  controller.send(cards);
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const op of ops) op({ op: "ready" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.resize(300);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(enter).not.toHaveBeenCalled();
  expect(mocks.shows).toEqual([]);

  hidden = false;
  away?.(false);
  await vi.waitFor(() => expect(mocks.shows).toEqual(["ask"]));
  expect(enter).toHaveBeenCalledExactlyOnceWith("ask", "right");
  controller.dispose();
});

it("plays the entrance again on Resume for a card that had already entered", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  let away: ((hidden: boolean) => void) | undefined;
  let hidden = false;
  const enter = vi.fn();
  const ops = new Set<(op: AskOp) => void>();
  const controller = createAskWindowController({
    presetId: null,
    rect: async () => ({ x: 0, y: 0, width: 458, height: 1, side: "right" }),
    bridge: {
      emitFrames: vi.fn(),
      emitEnter: enter,
      onOp: (cb) => {
        ops.add(cb);
        return () => ops.delete(cb);
      },
    },
    away: {
      get: () => hidden,
      subscribe: (cb) => {
        away = cb;
        return () => {
          away = undefined;
        };
      },
    },
  });
  const shown: boolean[] = [];
  controller.onShown((next) => shown.push(next));
  const cards = {
    frames: [
      {
        type: "ask" as const,
        ask: { ask_id: "a1", questions: [] },
      },
    ],
    name: "Rin",
  };

  controller.prepare();
  await vi.waitFor(() => expect(mocks.created).toEqual(["ask"]));
  mocks.reportWindow = true;
  mocks.onCreated[0]!();
  controller.send(cards);
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const op of ops) op({ op: "ready" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.resize(300);
  await vi.waitFor(() => expect(shown).toEqual([true]));
  expect(enter).toHaveBeenCalledExactlyOnceWith("ask", "right");

  hidden = true;
  away?.(true);
  expect(shown).toEqual([true, false]);

  hidden = false;
  away?.(false);
  await vi.waitFor(() => expect(mocks.shows).toEqual(["ask"]));
  expect(enter).toHaveBeenCalledTimes(2);
  expect(shown).toEqual([true, false, true]);
  controller.dispose();
});
