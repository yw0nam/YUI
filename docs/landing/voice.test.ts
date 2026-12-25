// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false }) as Response),
  );
}

function fixture() {
  document.body.innerHTML =
    '<div id="pet"></div><button id="sound" aria-pressed="false"></button><p id="live"></p>';
}

beforeEach(() => {
  vi.useFakeTimers();
  stubBrowser();
  fixture();
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("say", () => {
  it("pausing mid-line holds the rest of the words out of her bubble until the page goes on", async () => {
    const { say } = await import("./voice");
    const { setPaused } = await import("./shared/pause");
    const bubbleText = () => document.querySelector("#pet .yui-bubble__text")?.textContent ?? "";
    const spoken = say("hello world");

    await vi.advanceTimersByTimeAsync(100);
    setPaused(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(bubbleText()).not.toContain("world");

    setPaused(false);
    await vi.advanceTimersByTimeAsync(5000);
    await spoken;
    expect(bubbleText()).toContain("hello world");
  });
});
