// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

function stubBrowser() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false }) as Response),
  );
}

function fixture() {
  document.body.innerHTML = `
    <main id="stage">
      <section id="term" tabindex="0"></section>
      <div id="seatMark"></div>
      <div id="her"><button id="grab" hidden></button></div>
      <svg id="arc"><path id="arcPath"/><path id="arcHead"/><g id="arcHand"></g></svg>
      <div id="pet"></div>
      <form id="ask"><span id="askText"></span><button type="submit">Send</button></form>
      <button id="coach"></button>
      <section id="take">
        <p id="how">Paste</p><code id="prompt">prompt</code><button id="copy">Copy</button>
      </section>
      <p id="live"></p>
      <button id="pause" aria-pressed="false">II</button>
      <button id="sound" aria-pressed="false">M</button>
      <button id="replay">replay</button>
    </main>`;
  const stage = document.getElementById("stage") as HTMLElement;
  let width = 1200;
  let height = 800;
  Object.defineProperty(stage, "clientWidth", { get: () => width });
  Object.defineProperty(stage, "clientHeight", { get: () => height });
  const el = document.getElementById("term") as HTMLElement;
  Object.defineProperty(el, "offsetWidth", { value: 600 });
  Object.defineProperty(el, "offsetHeight", { value: 330 });
  el.setPointerCapture = () => {};
  return {
    resize: (nextWidth: number, nextHeight: number) => {
      width = nextWidth;
      height = nextHeight;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("main resize", () => {
  it("a resize without WebGL still places the terminal and lays the page out", async () => {
    vi.useFakeTimers();
    stubBrowser();
    const h = fixture();
    vi.resetModules();

    await import("./main");
    const terminal = await import("./scene/terminal");
    expect(terminal.terminalRect()).toEqual({ x: 60, y: 272, width: 600, height: 330 });

    h.resize(1100, 700);
    window.dispatchEvent(new Event("resize"));

    expect(terminal.terminalRect()).toEqual({ x: 55, y: 250, width: 600, height: 330 });
    const ask = document.getElementById("ask") as HTMLElement;
    expect(ask.style.transform).toBe("translate(643px, 158px)");
  });
});
