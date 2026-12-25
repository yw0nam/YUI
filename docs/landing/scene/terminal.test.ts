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
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const terminal = await import("./terminal");
  terminal.placeTerminal();
  return { el, frames, terminal };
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
    h.frames.shift()!(1000);
    expect(h.terminal.terminalRect().x).toBe(startX);
    h.frames.shift()!(1200);
    expect(h.terminal.terminalRect().x).toBe(midX);
    h.frames.shift()!(1400);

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
    h.frames.shift()!(0);
    h.frames.shift()!(200);
    h.frames.shift()!(400);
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
    h.frames.shift()!(0);
    h.frames.shift()!(200);
    h.frames.shift()!(400);
    const after = h.terminal.terminalRect();

    expect(after.x).toBe(16);
    expect(after.y).toBe(322);
    expect(after.y + after.height).toBe(584);
  });
});
