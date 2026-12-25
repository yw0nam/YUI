import { describe, expect, it } from "vitest";
import type { Box } from "./box";
import { type ResizeDeps, resizeHer } from "./resize";

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function harness() {
  let rect = { x: 500, y: 100, width: 400, height: 600 };
  const frames: string[] = [];
  const views: string[] = [];
  const widthsAtView: number[] = [];
  let bodyResized = 0;
  let entrance: { stop: AbortController; done: Promise<void> } | null = null;
  const box: Box = {
    frame: async () => ({ ...rect }),
    rect: () => ({ ...rect }),
    canvas: () => ({ ...rect }),
    moveTo: async (x, y) => {
      rect = { ...rect, x, y };
    },
    setFrame: (next) => {
      rect = { ...next };
      frames.push(`${next.x},${next.y},${next.width},${next.height}`);
      return Promise.resolve();
    },
    park() {},
    unpark() {},
  };
  const deps: ResizeDeps = {
    box,
    size: () => ({ width: 307, height: 461 }),
    body: {
      resized: () => {
        bodyResized += 1;
      },
    },
    renderer: {
      setViewWindow: (view) => {
        views.push(String(view));
        widthsAtView.push(rect.width);
      },
    },
    entrance: () => entrance,
  };
  return {
    deps,
    frames,
    views,
    widthsAtView,
    box,
    bodyResized: () => bodyResized,
    setEntrance(next: { stop: AbortController; done: Promise<void> } | null) {
      entrance = next;
    },
  };
}

describe("resizeHer", () => {
  it("a resize while an Entrance plays stops it and resizes her once it has ended", async () => {
    const h = harness();
    const stop = new AbortController();
    let end!: () => void;
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    h.setEntrance({ stop, done });

    resizeHer(h.deps);
    expect(stop.signal.aborted).toBe(true);
    expect(h.frames).toEqual([]);
    expect(h.bodyResized()).toBe(0);
    expect(h.box.rect()).toEqual({ x: 500, y: 100, width: 400, height: 600 });

    end();
    await settle();

    expect(h.frames).toEqual(["500,100,307,461"]);
    expect(h.bodyResized()).toBe(1);
  });

  it("a resize with no Entrance playing resizes her at once", () => {
    const h = harness();

    resizeHer(h.deps);

    expect(h.frames).toEqual(["500,100,307,461"]);
    expect(h.bodyResized()).toBe(1);
  });

  it("a resize asks the renderer to draw the new frame", () => {
    const h = harness();

    resizeHer(h.deps);

    expect(h.views).toEqual(["null"]);
    expect(h.widthsAtView).toEqual([307]);
  });
});
