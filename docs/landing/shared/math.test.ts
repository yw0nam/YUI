// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function open() {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  document.body.innerHTML = '<main id="stage"></main>';
  const { wait } = await import("./math");
  const { setPaused } = await import("../scene/pause");
  return { wait, setPaused };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("wait", () => {
  it("a wait started while the page is paused does not end, and ends after its time once the page goes on", async () => {
    const { wait, setPaused } = await open();
    let ended = false;
    const pending = wait(1000).then(() => {
      ended = true;
    });

    setPaused(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ended).toBe(false);

    setPaused(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
    await pending;
  });

  it("a wait paused partway ends after the time it had left once the page goes on", async () => {
    const { wait, setPaused } = await open();
    let ended = false;
    const pending = wait(1000).then(() => {
      ended = true;
    });

    await vi.advanceTimersByTimeAsync(400);
    setPaused(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ended).toBe(false);

    setPaused(false);
    await vi.advanceTimersByTimeAsync(599);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
    await pending;
  });
});
