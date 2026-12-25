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

const bubbleText = () => document.querySelector("#pet .yui-bubble__text")?.textContent ?? "";
const liveText = () => document.getElementById("live")?.textContent ?? "";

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
  it("shows each phrase when it starts and settles at the line's end", async () => {
    const { say } = await import("./voice");
    const shown: number[] = [];
    let done = false;
    const spoken = say("oh", (n) => shown.push(n)).then(() => {
      done = true;
    });

    expect(shown).toEqual([0]);
    await vi.advanceTimersByTimeAsync(600);
    expect(bubbleText()).toContain("Boring, boring");
    expect(bubbleText()).not.toContain("oh.");
    expect(bubbleText()).not.toContain("Now this one");

    await vi.advanceTimersByTimeAsync(856);
    expect(bubbleText()).not.toContain("oh.");
    await vi.advanceTimersByTimeAsync(1);
    expect(shown).toEqual([0, 1]);
    await vi.advanceTimersByTimeAsync(200);
    expect(bubbleText()).toContain("oh.");
    expect(bubbleText()).not.toContain("Now this one");

    await vi.advanceTimersByTimeAsync(343);
    expect(shown).toEqual([0, 1, 2]);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(500);
    await spoken;
    expect(done).toBe(true);
    expect(bubbleText()).toContain("Now this one");
  });

  it("pausing mid-line holds the rest of her words out of her bubble until the page goes on", async () => {
    const { say } = await import("./voice");
    const { setPaused } = await import("./shared/pause");
    const spoken = say("arrive");

    await vi.advanceTimersByTimeAsync(100);
    setPaused(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(bubbleText()).not.toContain("Roomier out here.");

    setPaused(false);
    await vi.advanceTimersByTimeAsync(5000);
    await spoken;
    expect(bubbleText()).toContain("just for tonight.");
  });

  it("a story line cuts the aside that is speaking", async () => {
    const { aside, say } = await import("./voice");
    const cut = aside("pat");
    expect(liveText()).toBe("I can't even feel it. ...Not stopping?");
    let asideDone = false;
    void cut.then(() => {
      asideDone = true;
    });

    const line = say("watch");
    expect(liveText()).toBe("Watch?");
    await vi.advanceTimersByTimeAsync(0);
    expect(asideDone).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(bubbleText()).toContain("Watch?");
    expect(bubbleText()).not.toContain("feel");

    await vi.advanceTimersByTimeAsync(1800);
    expect(bubbleText()).not.toContain("Not stopping?");
    await vi.advanceTimersByTimeAsync(300);
    await line;
  });

  it("an aside speaks once per page and stays quiet while a line speaks", async () => {
    const { aside, say } = await import("./voice");
    const line = say("watch");
    aside("pat");
    expect(liveText()).toBe("Watch?");
    expect(bubbleText()).not.toContain("I can't even feel it.");
    await vi.advanceTimersByTimeAsync(300);
    await line;

    const drag = aside("drag");
    expect(liveText()).toBe("Hey, easy. You're messing up my view.");
    await vi.advanceTimersByTimeAsync(800);
    expect(bubbleText()).toContain("Hey, easy.");
    await vi.advanceTimersByTimeAsync(1400);
    await drag;

    document.getElementById("live")!.textContent = "";
    await aside("drag");
    expect(liveText()).toBe("");
  });
});
