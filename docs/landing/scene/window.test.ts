// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
});

async function open() {
  vi.resetModules();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false }) as Response),
  );
  document.body.innerHTML =
    '<main id="stage"><div id="browser"><button id="play"></button></div><div id="pet"></div>' +
    '<button id="sound"></button><p id="live"></p><form id="ask"></form>' +
    '<section id="take"></section><button id="quit"></button></main>';
  const stage = document.getElementById("stage") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { value: 1200 });
  Object.defineProperty(stage, "clientHeight", { value: 800 });
  const { browser } = await import("./browser");
  browser.el.id = "browser";
  browser.el.innerHTML = '<button id="play"></button>';
  document.body.replaceChildren(stage);
  stage.append(browser.el);
  Object.defineProperty(browser.el, "offsetWidth", { value: 600 });
  Object.defineProperty(browser.el, "offsetHeight", { value: 330 });
  browser.el.setPointerCapture = () => {};
  const screen = await import("./window");
  screen.placeWindow(100, 200);
  return { el: browser.el, screen };
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("window drag and arrow keys", () => {
  it("arrow keys move the browser only while she sits on it, clamped so her seat stays on the page", async () => {
    const h = await open();
    expect(h.screen.browserRect()).toEqual({ x: 100, y: 200, width: 600, height: 330 });

    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(h.screen.browserRect().x).toBe(100);

    let moved = 0;
    h.screen.onMoved(() => moved++);
    h.screen.setDraggable(true, { minX: 50, maxX: 140, minY: 150, maxY: 500 });
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(h.screen.browserRect().x).toBe(124);
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(h.screen.browserRect().x).toBe(140);
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(h.screen.browserRect().y).toBe(152);
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(h.screen.browserRect()).toEqual({ x: 140, y: 150, width: 600, height: 330 });
    expect(moved).toBe(6);
  });

  it("a drag follows the pointer within her seat's limits and ends when the pointer is let go", async () => {
    const h = await open();
    const events: string[] = [];
    h.screen.onMoved(() => events.push("moved"));
    h.screen.onDrag((dragging) => events.push(dragging ? "drag start" : "drag end"));
    h.screen.setDraggable(true, { minX: 50, maxX: 400, minY: 0, maxY: 500 });

    h.el.dispatchEvent(pointer("pointerdown", 200, 300));
    expect(events).toEqual([]);
    h.el.dispatchEvent(pointer("pointermove", 230, 320));
    expect(h.screen.browserRect()).toMatchObject({ x: 130, y: 220 });
    h.el.dispatchEvent(pointer("pointermove", 900, 900));
    expect(h.screen.browserRect()).toMatchObject({ x: 400, y: 500 });
    h.el.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
    h.el.dispatchEvent(pointer("pointermove", 10, 10));

    expect(h.screen.browserRect()).toMatchObject({ x: 400, y: 500 });
    expect(events).toEqual(["drag start", "moved", "moved", "drag end"]);
  });

  it("a press on a control inside the browser does not drag it", async () => {
    const h = await open();
    h.screen.setDraggable(true, { minX: 0, maxX: 1200, minY: 0, maxY: 800 });
    const play = document.getElementById("play") as HTMLElement;

    play.dispatchEvent(pointer("pointerdown", 200, 300));
    play.dispatchEvent(pointer("pointermove", 260, 340));

    expect(h.screen.browserRect()).toMatchObject({ x: 100, y: 200 });
  });

  it("setDraggable(false) ends a drag that is running", async () => {
    const h = await open();
    const events: string[] = [];
    h.screen.onDrag((dragging) => events.push(dragging ? "start" : "end"));
    h.screen.setDraggable(true, { minX: 0, maxX: 1200, minY: 0, maxY: 800 });
    h.el.dispatchEvent(pointer("pointerdown", 200, 300));
    h.el.dispatchEvent(pointer("pointermove", 230, 320));
    expect(h.screen.browserRect()).toMatchObject({ x: 130, y: 220 });

    h.screen.setDraggable(false);
    h.el.dispatchEvent(pointer("pointermove", 300, 400));
    expect(h.screen.browserRect()).toMatchObject({ x: 130, y: 220 });
    expect(events).toEqual(["start", "end"]);
  });

  it("cutToPage pulls the browser back onto the page, and a visitor move is remembered until it is placed again", async () => {
    const h = await open();
    h.screen.placeWindow(1000, 700);
    expect(h.screen.movedByVisitor()).toBe(false);

    h.screen.setDraggable(true, { minX: 0, maxX: 1200, minY: 0, maxY: 800 });
    h.el.dispatchEvent(pointer("pointerdown", 1000, 700));
    h.el.dispatchEvent(pointer("pointermove", 1100, 760));
    expect(h.screen.movedByVisitor()).toBe(true);

    h.screen.cutToPage();
    expect(h.screen.browserRect()).toMatchObject({ x: 600, y: 470 });
    h.screen.placeWindow(100, 200);
    expect(h.screen.movedByVisitor()).toBe(false);
  });
});
