import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  errors: [] as Array<(event: { payload: unknown }) => void>,
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class {
    static getByLabel() {
      return Promise.resolve(null);
    }
    once(event: string, cb: (event: { payload: unknown }) => void) {
      if (event === "tauri://error") mocks.errors.push(cb);
      return Promise.resolve(() => {});
    }
    destroy() {
      return Promise.resolve();
    }
  },
}));

import { createAskWindowController } from "./ask-window";

afterEach(() => {
  vi.unstubAllGlobals();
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

  expect(shown).toEqual([false]);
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
