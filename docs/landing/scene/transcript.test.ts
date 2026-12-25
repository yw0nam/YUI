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
  document.body.innerHTML =
    '<main id="stage"><section id="term"></section><p id="live"></p></main>';
  const el = document.getElementById("term") as HTMLElement;
  const { terminal } = await import("./transcript");
  return { el, terminal };
}

function barOf(el: HTMLElement): HTMLElement {
  return [...el.children].find((child) => child.textContent?.includes("YUI")) as HTMLElement;
}

function percentOf(bar: HTMLElement): number {
  return Number(bar.textContent?.match(/(\d+)%/)?.[1]);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("terminal text", () => {
  it("the model arrives while the command is still being typed: the bar appears after the reply, runs to 100 % and Look down. comes after it", async () => {
    const { el, terminal } = await open();
    const woken = terminal.wake();
    await vi.advanceTimersByTimeAsync(100);
    terminal.progress(0.4);
    terminal.progress(1);
    expect(el.textContent).not.toContain("YUI");

    await vi.advanceTimersByTimeAsync(2000);
    await woken;
    expect(el.textContent).toContain("Give yourself a body.");
    expect(el.textContent).toContain("Okay. One moment.");
    expect(el.textContent).not.toContain("Look down.");
    const bar = barOf(el);
    expect(percentOf(bar)).toBe(0);

    const ready = terminal.ready();
    await vi.advanceTimersByTimeAsync(2000);
    await ready;

    const text = el.textContent ?? "";
    expect(text.indexOf("Okay. One moment.")).toBeLessThan(text.indexOf("YUI"));
    expect(percentOf(bar)).toBe(100);
    expect(text.indexOf("100%")).toBeLessThan(text.indexOf("Look down."));
  });

  it("a load that fails at 40 % and Try again clears the message, restarts the bar at 0 % and ready() still ends at 100 % and Look down.", async () => {
    const { el, terminal } = await open();
    const woken = terminal.wake();
    await vi.advanceTimersByTimeAsync(2000);
    await woken;

    terminal.progress(0.4);
    await vi.advanceTimersByTimeAsync(100);
    const bar = barOf(el);
    expect(percentOf(bar)).toBeGreaterThan(0);

    const failed = terminal.failed();
    expect(el.textContent).toContain("She could not load.");
    expect(el.textContent).toContain("github.com/yw0nam/YUI");
    expect(bar.hidden).toBe(true);

    (el.querySelector("button") as HTMLButtonElement).click();
    expect(el.textContent).not.toContain("She could not load.");
    expect(bar.hidden).toBe(false);
    expect(percentOf(bar)).toBe(0);

    terminal.progress(0.4);
    const ready = terminal.ready();
    await vi.advanceTimersByTimeAsync(2000);
    await failed;
    await ready;

    const text = el.textContent ?? "";
    expect(percentOf(bar)).toBe(100);
    expect(text.indexOf("100%")).toBeLessThan(text.indexOf("Look down."));
  });
});
