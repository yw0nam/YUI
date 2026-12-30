// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanvasSize } from "./canvas-size";

function createFixture() {
  let width = 400;
  const height = 600;
  let left = 0;
  let top = 0;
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
  mount.getBoundingClientRect = () =>
    ({
      x: left,
      y: top,
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      toJSON: () => ({}),
    }) as DOMRect;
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
    moveTo: (x: number, y: number) => {
      left = x;
      top = y;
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

  it("the observer draws her at the new size", () => {
    const fixture = createFixture();

    fixture.setWidth(800);
    fixture.runObserver();

    expect(fixture.calls).toEqual([["setSize", 800, 600], ["resizeRig", 800, 600], ["draw"]]);
  });

  it.each([
    {
      name: "the observer fires before the resize call settles",
      observerFirst: true,
      expected: [
        ["framing"],
        ["setSize", 800, 600],
        ["resizeRig", 800, 600],
        ["draw"],
        ["framing"],
        ["resizeRig", 800, 600],
      ],
    },
    {
      name: "the observer fires after the resize call settles",
      observerFirst: false,
      expected: [["framing"], ["setSize", 800, 600], ["resizeRig", 800, 600], ["draw"]],
    },
  ])("her new size is drawn once, with its framing, and that framing stands when the call settles: $name", async ({
    observerFirst,
    expected,
  }) => {
    const fixture = createFixture();
    let settle!: () => void;
    const resizing = fixture.canvasSize.resizeWith(
      () => fixture.calls.push(["framing"]),
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    fixture.setWidth(800);
    if (observerFirst) {
      fixture.runObserver();
      settle();
    } else {
      settle();
    }
    await resizing;
    if (!observerFirst) fixture.runObserver();

    expect(fixture.calls).toEqual(expected);
  });

  it.each([
    { name: "a call that changes no size", rejects: false },
    { name: "a call that rejects", rejects: true },
  ])("$name: the framing is still applied, and a rejection reaches the caller", async ({
    rejects,
  }) => {
    const fixture = createFixture();
    const resizing = fixture.canvasSize.resizeWith(
      () => fixture.calls.push(["framing"]),
      async () => {
        if (rejects) throw new Error("boom");
      },
    );
    if (rejects) await expect(resizing).rejects.toThrow("boom");
    else await resizing;

    expect(fixture.calls).toEqual([["framing"], ["resizeRig", 400, 600]]);
  });

  it("a redraw at an unchanged size draws her", () => {
    const fixture = createFixture();

    fixture.canvasSize.redraw();

    expect(fixture.calls).toEqual([["draw"]]);
  });

  it("a resize replaced by a newer one leaves the newer framing", async () => {
    const fixture = createFixture();
    let settleA!: () => void;
    let settleB!: () => void;
    const a = fixture.canvasSize.resizeWith(
      () => fixture.calls.push(["framing", "A"]),
      () =>
        new Promise<void>((resolve) => {
          settleA = resolve;
        }),
    );
    const b = fixture.canvasSize.resizeWith(
      () => fixture.calls.push(["framing", "B"]),
      () =>
        new Promise<void>((resolve) => {
          settleB = resolve;
        }),
    );
    settleB();
    await b;
    settleA();
    await a;

    expect(fixture.calls).toEqual([
      ["framing", "B"],
      ["resizeRig", 400, 600],
    ]);
  });

  it("a view window change at the same size moves the camera and keeps the canvas", () => {
    const fixture = createFixture();

    fixture.canvasSize.resize();

    expect(fixture.calls).toEqual([["resizeRig", 400, 600]]);
  });

  it("a mount that moves with its size unchanged gives its new place", () => {
    const fixture = createFixture();

    fixture.moveTo(50, 20);
    const { left, top } = fixture.canvasSize.rect();

    expect({ left, top }).toEqual({ left: 50, top: 20 });
  });
});
