import { describe, expect, it } from "vitest";
import type { Box } from "./box";
import { type ResizeDeps, resizeHer } from "./resize";

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function harness(
  opts: {
    climbing?: boolean;
    falling?: boolean;
    seated?: boolean;
    placed?: boolean;
    moved?: boolean;
  } = {},
) {
  let rect = { x: 500, y: 100, width: 400, height: 600 };
  const frames: string[] = [];
  const views: string[] = [];
  const widthsAtView: number[] = [];
  const log: string[] = [];
  let bodyResized = 0;
  let layout = 0;
  let entrance: { stop: AbortController; done: Promise<void> } | null = null;
  const box: Box = {
    frame: async () => ({ ...rect }),
    rect: () => ({ ...rect }),
    moveTo: async (x, y) => {
      rect = { ...rect, x, y };
    },
    setFrame: (next) => {
      rect = { ...next };
      frames.push(`${next.x},${next.y},${next.width},${next.height}`);
      log.push("box");
      return Promise.resolve();
    },
    park() {},
    unpark() {},
    origin: () => ({ x: rect.x, y: rect.y }),
  };
  const deps: ResizeDeps = {
    box,
    size: () => ({ width: 307, height: 461 }),
    body: {
      resized: () => {
        bodyResized += 1;
        log.push("body");
      },
    },
    renderer: {
      setViewWindow: (view) => {
        views.push(String(view));
        widthsAtView.push(rect.width);
        log.push("view");
      },
    },
    entrance: () => entrance,
    endClimb: async () => {
      await Promise.resolve();
      if (!opts.climbing) return false;
      log.push("end climb");
      return true;
    },
    seatOnBrowser: async () => {
      log.push("seat");
    },
    freezeFall: () => {
      if (!opts.falling) return false;
      log.push("freeze");
      return true;
    },
    seated: () => opts.seated ?? false,
    browser: {
      placed: () => opts.placed ?? false,
      moved: () => opts.moved ?? false,
      place: () => void log.push("place"),
      cut: () => void log.push("cut"),
    },
    layout: () => {
      layout += 1;
      log.push("layout");
    },
  };
  return {
    deps,
    frames,
    views,
    widthsAtView,
    log,
    box,
    bodyResized: () => bodyResized,
    layouts: () => layout,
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

    const resizing = resizeHer(h.deps);
    expect(stop.signal.aborted).toBe(true);
    await settle();
    expect(h.frames).toEqual([]);
    expect(h.bodyResized()).toBe(0);
    expect(h.box.rect()).toEqual({ x: 500, y: 100, width: 400, height: 600 });

    end();
    await resizing;

    expect(h.frames).toEqual(["500,100,307,461"]);
    expect(h.bodyResized()).toBe(1);
  });

  it("a resize with no Entrance playing resizes her at once", async () => {
    const h = harness();

    await resizeHer(h.deps);

    expect(h.frames).toEqual(["500,100,307,461"]);
    expect(h.bodyResized()).toBe(1);
    expect(h.layouts()).toBe(1);
  });

  it("a resize asks the renderer to draw the new frame", async () => {
    const h = harness();

    await resizeHer(h.deps);

    expect(h.views).toEqual(["null"]);
    expect(h.widthsAtView).toEqual([307]);
    expect(h.layouts()).toBe(1);
  });

  it("on a resize it ends a climb, places the browser when it is not dragged, sizes her box, seats her on it and then lays out", async () => {
    const h = harness({ climbing: true, placed: true });

    await resizeHer(h.deps);

    expect(h.log).toEqual(["end climb", "place", "cut", "box", "seat", "view", "layout"]);
    expect(h.layouts()).toBe(1);
  });

  it("cuts a browser the visitor dragged to the page instead of placing it, and seats her on it", async () => {
    const h = harness({ placed: true, moved: true, seated: true });

    await resizeHer(h.deps);

    expect(h.log).toEqual(["cut", "box", "seat", "view", "layout"]);
  });

  it("freezes a fall before placing the browser and lands her on the floor after her box is resized", async () => {
    const h = harness({ falling: true, placed: true });

    await resizeHer(h.deps);

    expect(h.log).toEqual(["freeze", "place", "cut", "box", "body", "view", "layout"]);
    expect(h.bodyResized()).toBe(1);
  });
});
