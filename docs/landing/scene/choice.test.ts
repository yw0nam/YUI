// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChoice } from "./choice";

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

function harness() {
  const events: string[] = [];
  const make = (name: string) => {
    const waiters: (() => void)[] = [];
    return {
      offer: () => void events.push(`${name} offer`),
      withdraw: () => void events.push(`${name} withdraw`),
      pressed: () =>
        new Promise<void>((resolve) => {
          waiters.push(resolve);
        }),
      press: () => {
        for (const resolve of waiters.splice(0)) resolve();
      },
    };
  };
  const play = make("Play");
  const quit = make("Quit");
  const choice = createChoice({ play, quit });
  return { choice, events, pressPlay: play.press, pressQuit: quit.press };
}

beforeEach(() => {
  document.body.innerHTML = '<p id="live"></p>';
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createChoice", () => {
  it("lights Play at once, shows Quit 2 s later, and a press on Play settles play and withdraws Quit", async () => {
    const h = harness();
    const result = h.choice.first();
    expect(h.events).toEqual(["Play offer"]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(h.events).toEqual(["Play offer"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.events).toEqual(["Play offer", "Quit offer"]);

    h.pressPlay();
    await expect(result).resolves.toBe("play");
    expect(h.events).toEqual(["Play offer", "Quit offer", "Quit withdraw"]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(h.events).toEqual(["Play offer", "Quit offer", "Quit withdraw"]);
  });

  it("tells a screen reader of Play together with her question, and of Quit when it shows", async () => {
    const h = harness();
    const live = document.getElementById("live") as HTMLElement;
    live.textContent = "Watch?";

    void h.choice.first();
    expect(live.textContent).toBe("Watch? Press Play.");
    await vi.advanceTimersByTimeAsync(2000);
    expect(live.textContent).toBe("Or press Quit.");
  });

  it("a press on Play before 2 s settles play and Quit never shows", async () => {
    const h = harness();
    const result = h.choice.first();
    await vi.advanceTimersByTimeAsync(500);
    h.pressPlay();
    await expect(result).resolves.toBe("play");

    await vi.advanceTimersByTimeAsync(12000);
    expect(h.events).toEqual(["Play offer"]);
  });

  it("a press on Quit settles quit and Quit stays", async () => {
    const h = harness();
    const result = h.choice.first();
    await vi.advanceTimersByTimeAsync(2000);
    h.pressQuit();
    await expect(result).resolves.toBe("quit");

    await vi.advanceTimersByTimeAsync(12000);
    expect(h.events).toEqual(["Play offer", "Quit offer"]);
  });

  it("with no press it settles none after 10 s and withdraws Quit", async () => {
    const h = harness();
    const result = h.choice.first();
    await vi.advanceTimersByTimeAsync(9999);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe("none");
    expect(h.events).toEqual(["Play offer", "Quit offer", "Quit withdraw"]);
  });

  it("play after Quit settles on a later press on Play", async () => {
    const h = harness();
    const result = h.choice.first();
    await vi.advanceTimersByTimeAsync(2000);
    h.pressQuit();
    await expect(result).resolves.toBe("quit");
    expect(h.events).toEqual(["Play offer", "Quit offer"]);

    const playing = h.choice.play();
    h.pressPlay();
    await playing;
  });
});
