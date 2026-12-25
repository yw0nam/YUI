import { describe, expect, it } from "vitest";
import type { Box } from "./box";
import { type ResizeDeps, resizeHer } from "./resize";

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

function harness(opts: { climbing?: boolean } = {}) {
  let rect = { x: 500, y: 100, width: 400, height: 600 };
  const log: string[] = [];
  let entrance: { stop: AbortController; done: Promise<void> } | null = null;
  const box: Box = {
    frame: async () => ({ ...rect }),
    rect: () => ({ ...rect }),
    canvas: () => ({ ...rect }),
    moveTo: async (x, y) => {
      rect = { ...rect, x, y };
    },
    setFrame: async (next) => {
      rect = { ...next };
      log.push(`box ${next.x},${next.y},${next.width},${next.height}`);
    },
    park() {},
    unpark() {},
  };
  const deps: ResizeDeps = {
    box,
    size: () => ({ width: 307, height: 461 }),
    body: { resized: () => void log.push("her place") },
    renderer: { setViewWindow: (view) => void log.push(`view ${view}`) },
    entrance: () => entrance,
    climb: {
      end: async () => {
        if (opts.climbing) log.push("climb ends");
      },
      seat: async () => {
        if (opts.climbing) log.push("seated");
        return opts.climbing ?? false;
      },
    },
    browserResized: () => void log.push("browser"),
    layout: () => void log.push("layout"),
    refitted: async () => void log.push("canvas"),
  };
  return {
    deps,
    log,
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
    expect(h.log).toEqual([]);

    end();
    await resizing;
    expect(h.log).toContain("her place");
  });

  it.each([
    {
      while: "she stands or sits",
      climbing: false,
      order: ["browser", "box 500,100,307,461", "view null", "canvas", "her place", "layout"],
    },
    {
      while: "she climbs",
      climbing: true,
      order: [
        "climb ends",
        "browser",
        "box 500,100,307,461",
        "view null",
        "canvas",
        "seated",
        "layout",
      ],
    },
  ])("a resize while $while places the browser, then her once her canvas has its new size", async ({
    climbing,
    order,
  }) => {
    const h = harness({ climbing });

    await resizeHer(h.deps);

    expect(h.log).toEqual(order);
  });
});
