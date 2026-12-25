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

async function openPhone(pageHeight: number) {
  const { el } = await open();
  const stage = document.getElementById("stage") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { value: 390 });
  Object.defineProperty(stage, "clientHeight", { value: pageHeight });
  Object.defineProperty(el, "offsetWidth", { value: 358 });
  let height = 262;
  Object.defineProperty(el, "offsetHeight", { get: () => height });
  const { placeTerminal, terminalRect } = await import("./terminal");
  placeTerminal();
  const { terminal } = await import("./transcript");
  return { el, terminal, terminalRect, grow: (next: number) => (height = next) };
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

  it("a failed load on a phone page keeps the terminal inside the page", async () => {
    const { el, terminal, terminalRect, grow } = await openPhone(500);
    const woken = terminal.wake();
    await vi.advanceTimersByTimeAsync(2000);
    await woken;

    grow(420);
    terminal.failed();
    const { y, height } = terminalRect();

    expect(el.textContent).toContain("She could not load.");
    expect(y).toBe(64);
    expect(y + height).toBe(484);
    expect(y + height).toBeLessThanOrEqual(500);
  });

  it("says she could not be drawn when the browser cannot show WebGL", async () => {
    const { el, terminal } = await open();
    const woken = terminal.wake();
    await vi.advanceTimersByTimeAsync(2000);
    await woken;

    terminal.undrawn();

    expect(el.textContent).toContain("She could not be drawn.");
    const dimmed = [...el.querySelectorAll("i")].map((node) => node.textContent ?? "");
    expect(dimmed).toContain("This browser has WebGL turned off. Meet her on");
    expect(el.querySelector("a")?.getAttribute("href")).toBe("https://github.com/yw0nam/YUI");
    expect(el.querySelector("button")).toBeNull();
  });
});
