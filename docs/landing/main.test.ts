// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

function stubBrowser() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion"),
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
      <div id="evening"></div>
      <section id="term"></section>
      <section id="browser" tabindex="0"></section>
      <div id="her"><button type="button" id="grab" hidden></button></div>
      <div id="pet"></div>
      <form id="ask"><span id="askText"></span><button type="submit">Send</button></form>
      <button type="button" id="quit" disabled></button>
      <section id="take"><p id="how">Paste</p><code id="prompt">prompt</code><button id="copy">Copy</button></section>
      <p id="live"></p>
      <button id="pause" aria-pressed="false">II</button>
      <button id="sound" aria-pressed="false">M</button>
      <button id="replay">replay</button>
    </main>`;
  const stage = document.getElementById("stage") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { get: () => 1200 });
  Object.defineProperty(stage, "clientHeight", { get: () => 800 });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("main", () => {
  it("starts in a browser without WebGL and says she could not be drawn", async () => {
    vi.useFakeTimers();
    stubBrowser();
    fixture();
    vi.resetModules();

    await import("./main");
    await vi.advanceTimersByTimeAsync(5000);

    expect(document.getElementById("term")?.textContent).toContain(
      "My body cannot be drawn here: this browser has WebGL turned off. See github.com/yw0nam/YUI",
    );
    expect(document.querySelector("#ask button")?.textContent).toBe("Send");
  });
});
