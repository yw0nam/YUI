// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createBox } from "./box";

describe("createBox", () => {
  it("parks her element once over the area and moves only her view window inside it, and unparks to her place", async () => {
    const el = document.createElement("div");
    const box = createBox(el, { x: 400, y: 100, width: 400, height: 600 });
    const views: unknown[] = [];
    const renderer = {
      setViewWindow(view: { x: number; y: number; width: number; height: number } | null) {
        views.push(view);
      },
    };

    box.park({ x: 100, y: 0, width: 900, height: 900 }, renderer);

    expect(el.style.width).toBe("900px");
    expect(el.style.height).toBe("900px");
    expect(el.style.transform).toBe("translate(100px, 0px)");
    expect(views.at(-1)).toEqual({ x: 300, y: 100, width: 400, height: 600 });
    expect(box.rect()).toEqual({ x: 400, y: 100, width: 400, height: 600 });

    await box.moveTo(500, 200);

    expect(box.rect()).toEqual({ x: 500, y: 200, width: 400, height: 600 });
    expect(el.style.transform).toBe("translate(100px, 0px)");
    expect(el.style.width).toBe("900px");
    expect(views.at(-1)).toEqual({ x: 400, y: 200, width: 400, height: 600 });

    box.unpark();

    expect(el.style.width).toBe("400px");
    expect(el.style.height).toBe("600px");
    expect(el.style.transform).toBe("translate(500px, 200px)");
    expect(views.at(-1)).toBeNull();
  });
  it("origin is the parked area while parked and her own place after unpark", () => {
    const el = document.createElement("div");
    const box = createBox(el, { x: 400, y: 100, width: 400, height: 600 });
    const renderer = { setViewWindow() {} };

    expect(box.origin()).toEqual({ x: 400, y: 100 });
    box.park({ x: 100, y: 0, width: 900, height: 900 }, renderer);
    expect(box.origin()).toEqual({ x: 100, y: 0 });
    box.unpark();
    expect(box.origin()).toEqual({ x: 400, y: 100 });
  });
});
