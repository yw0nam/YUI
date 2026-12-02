import { afterEach, expect, it, vi } from "vitest";
import type { AskOp } from "../../bridge/ask/ask-bridge";

const mocks = vi.hoisted(() => ({
  created: [] as string[],
  reportWindow: false,
  destroyed: [] as string[],
  onCreated: [] as Array<() => void>,
  errors: [] as Array<(event: { payload: unknown }) => void>,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class {
    constructor(label: string) {
      mocks.created.push(label);
    }

    static getByLabel(label: string) {
      return Promise.resolve(
        mocks.reportWindow
          ? {
              destroy: async () => {
                mocks.destroyed.push(label);
              },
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
  },
}));

import { createAskWindowController } from "./ask-window";

afterEach(() => {
  vi.useRealTimers();
  mocks.reportWindow = false;
  mocks.destroyed.length = 0;
  vi.unstubAllGlobals();
  mocks.created.length = 0;
  mocks.onCreated.length = 0;
  mocks.errors.length = 0;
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
        ask: { ask_id: "a1", prompt: "Which folder?", choices: [], text: true },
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
