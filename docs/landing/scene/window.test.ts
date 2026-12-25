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
  const size = { width: 1200, height: 800 };
  Object.defineProperty(stage, "clientWidth", { get: () => size.width });
  Object.defineProperty(stage, "clientHeight", { get: () => size.height });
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
  return { el: browser.el, screen, size };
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

  it("takes Tab and names its keys only while it can be moved", async () => {
    const h = await open();
    const state = () => ({ tab: h.el.tabIndex, keys: /arrow keys/.test(h.el.ariaLabel ?? "") });

    h.screen.setDraggable(true, { minX: 0, maxX: 600, minY: 0, maxY: 470 });
    expect(state()).toEqual({ tab: 0, keys: true });
    h.screen.setDraggable(false);
    expect(state()).toEqual({ tab: -1, keys: false });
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

  it("a page that got smaller has the whole browser on it again", async () => {
    const h = await open();
    h.screen.placeWindow(500, 460);

    Object.assign(h.size, { width: 390, height: 700 });
    h.screen.resized();

    const { x, y } = h.screen.browserRect();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + Number.parseFloat(h.el.style.width)).toBeLessThanOrEqual(390);
    expect(y + Number.parseFloat(h.el.style.height)).toBeLessThanOrEqual(700);
  });

  it("a page that got smaller keeps the browser where the visitor moved it, cut to the page", async () => {
    const h = await open();
    h.screen.setDraggable(true, { minX: 0, maxX: 600, minY: 0, maxY: 470 });
    h.el.dispatchEvent(pointer("pointerdown", 200, 300));
    h.el.dispatchEvent(pointer("pointermove", 150, 600));
    expect(h.screen.browserRect()).toMatchObject({ x: 50, y: 470 });

    Object.assign(h.size, { height: 700 });
    h.screen.resized();

    expect(h.screen.browserRect()).toMatchObject({ x: 50, y: 370 });
  });
});
