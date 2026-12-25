// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvasSize } from "./canvas-size";

describe("createCanvasSize", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("she is drawn again as soon as the canvas has a new size", () => {
    let width = 400;
    const height = 600;
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          resized = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const mount = document.createElement("div");
    Object.defineProperty(mount, "clientWidth", { get: () => width });
    Object.defineProperty(mount, "clientHeight", { get: () => height });

    const calls: unknown[] = [];
    createCanvasSize({
      mount,
      setSize: (w, h) => calls.push(["setSize", w, h]),
      rigResize: (w, h) => calls.push(["rigResize", w, h]),
      draw: () => calls.push(["draw"]),
    });
    calls.length = 0;

    width = 800;
    resized();

    expect(calls).toEqual([["setSize", 800, 600], ["rigResize", 800, 600], ["draw"]]);
  });
});
