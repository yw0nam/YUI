// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvasSize } from "./canvas-size";

function createFixture() {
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
  const canvasSize = createCanvasSize({
    mount,
    setSize: (w, h) => calls.push(["setSize", w, h]),
    resizeRig: (w, h) => calls.push(["resizeRig", w, h]),
    draw: () => calls.push(["draw"]),
  });
  calls.length = 0;
  return {
    calls,
    canvasSize,
    setWidth: (next: number) => {
      width = next;
    },
    runObserver: () => resized(),
  };
}

describe("createCanvasSize", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a resize draws her at the new size and the observer that follows leaves the canvas alone", () => {
    const fixture = createFixture();

    fixture.setWidth(800);
    fixture.canvasSize.resize();
    fixture.runObserver();

    expect(fixture.calls).toEqual([["setSize", 800, 600], ["resizeRig", 800, 600], ["draw"]]);
  });

  it("the observer sizes the canvas without drawing her", () => {
    const fixture = createFixture();

    fixture.setWidth(800);
    fixture.runObserver();

    expect(fixture.calls).toEqual([
      ["setSize", 800, 600],
      ["resizeRig", 800, 600],
    ]);
  });

  it("a view window change at the same size moves the camera and keeps the canvas", () => {
    const fixture = createFixture();

    fixture.canvasSize.resize();

    expect(fixture.calls).toEqual([["resizeRig", 400, 600]]);
  });
});
