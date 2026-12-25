// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

async function open(
  reduced = false,
  size = { pageWidth: 1200, pageHeight: 800, termWidth: 600, termHeight: 330 },
) {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  document.body.innerHTML = '<main id="stage"><section id="term" tabindex="0"></section></main>';
  const stage = document.getElementById("stage") as HTMLElement;
  const el = document.getElementById("term") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { value: size.pageWidth });
  Object.defineProperty(stage, "clientHeight", { value: size.pageHeight });
  Object.defineProperty(el, "offsetWidth", { value: size.termWidth });
  Object.defineProperty(el, "offsetHeight", { value: size.termHeight });
  el.setPointerCapture = () => {};
  const frames: { id: number; run: FrameRequestCallback }[] = [];
  let nextFrame = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.push({ id, run: cb });
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    const index = frames.findIndex((frame) => frame.id === id);
    if (index >= 0) frames.splice(index, 1);
  });
  const terminal = await import("./terminal");
  terminal.placeTerminal();
  return {
    el,
    frames,
    terminal,
    runFrame(now: number) {
      const frame = frames.shift();
      if (!frame) throw new Error("no pending frame");
      frame.run(now);
    },
  };
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("slideTerminal", () => {
  it.each([
    [0, 60, 140, 220],
    [15, 420, 340, 260],
  ])("slideTerminal moves the terminal from x %i by 160 px toward the side with more room over 400 ms", async (presses, startX, midX, endX) => {
    const h = await open();
    let moves = 0;
    h.terminal.onTerminalMoved(() => moves++);
    for (let i = 0; i < presses; i++) {
      h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    }
    expect(h.terminal.terminalRect().x).toBe(startX);
    moves = 0;

    h.terminal.slideTerminal();
    expect(h.terminal.terminalTouched()).toBe(true);
    expect(h.frames).toHaveLength(1);
    h.runFrame(1000);
    expect(h.terminal.terminalRect().x).toBe(startX);
    h.runFrame(1200);
    expect(h.terminal.terminalRect().x).toBe(midX);
    h.runFrame(1400);

    expect(h.terminal.terminalRect().x).toBe(endX);
    expect(h.frames).toHaveLength(0);
    expect(moves).toBe(3);
  });

  it("slideTerminal moves the terminal at once under reduced motion", async () => {
    const h = await open(true);
    expect(h.terminal.terminalRect().x).toBe(60);

    h.terminal.slideTerminal();

    expect(h.terminal.terminalRect().x).toBe(220);
    expect(h.terminal.terminalTouched()).toBe(true);
    expect(h.frames).toHaveLength(0);
  });

  it("a page 420 px high keeps the terminal's bottom edge inside", async () => {
    const h = await open(false, {
      pageWidth: 1200,
      pageHeight: 420,
      termWidth: 600,
      termHeight: 330,
    });

    const rect = h.terminal.terminalRect();

    expect(rect.y).toBe(50);
    expect(rect.y + rect.height).toBeLessThanOrEqual(420);
  });

  it("slideTerminal on a 390 px phone slides straight down and keeps the terminal inside the page", async () => {
    const h = await open(false, {
      pageWidth: 390,
      pageHeight: 844,
      termWidth: 358,
      termHeight: 262,
    });
    const before = h.terminal.terminalRect();
    expect(before.x).toBe(16);

    h.terminal.slideTerminal();
    h.runFrame(0);
    h.runFrame(200);
    h.runFrame(400);
    const after = h.terminal.terminalRect();

    expect(after.x).toBe(16);
    expect(after.y - before.y).toBeCloseTo(160);
    expect(after.x + after.width).toBeLessThanOrEqual(390);
    expect(after.y + after.height).toBeLessThanOrEqual(844);
  });

  it("slideTerminal slides down only the room the page has below, leaving a 16 px margin", async () => {
    const h = await open(false, {
      pageWidth: 390,
      pageHeight: 600,
      termWidth: 358,
      termHeight: 262,
    });
    expect(h.terminal.terminalRect().y).toBe(236);

    h.terminal.slideTerminal();
    h.runFrame(0);
    h.runFrame(200);
    h.runFrame(400);
    const after = h.terminal.terminalRect();

    expect(after.x).toBe(16);
    expect(after.y).toBe(322);
    expect(after.y + after.height).toBe(584);
  });

  it("a press on the terminal during a slide ends it and the drag puts the terminal where the pointer is", async () => {
    const h = await open();
    h.terminal.slideTerminal();
    h.runFrame(1000);
    h.runFrame(1200);
    expect(h.terminal.terminalRect().x).toBe(140);

    h.el.dispatchEvent(pointer("pointerdown", 200, 300));
    h.el.dispatchEvent(pointer("pointermove", 230, 320));

    expect(h.frames).toHaveLength(0);
    expect(h.terminal.terminalRect()).toEqual({ x: 170, y: 292, width: 600, height: 330 });
  });

  it("an arrow key during a slide ends it and moves the terminal from where it is", async () => {
    const h = await open();
    h.terminal.slideTerminal();
    h.runFrame(1000);
    h.runFrame(1200);
    expect(h.terminal.terminalRect().x).toBe(140);

    h.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));

    expect(h.frames).toHaveLength(0);
    expect(h.terminal.terminalRect().x).toBe(116);
  });

  it("seatPoint stays on the visible part of the terminal with room for half her seat mark", async () => {
    const h = await open(false, {
      pageWidth: 1440,
      pageHeight: 900,
      termWidth: 620,
      termHeight: 330,
    });
    expect(h.terminal.seatPoint().x).toBeCloseTo(493.6);

    h.el.dispatchEvent(pointer("pointerdown", 100, 100));
    h.el.dispatchEvent(pointer("pointermove", 1500, 100));
    h.el.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
    expect(h.terminal.seatPoint()).toEqual({ x: 1375, y: 306 });

    h.el.dispatchEvent(pointer("pointerdown", 1400, 100));
    h.el.dispatchEvent(pointer("pointermove", -1000, 100));
    h.el.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 }));
    expect(h.terminal.seatPoint()).toEqual({ x: 65, y: 306 });
  });
});
