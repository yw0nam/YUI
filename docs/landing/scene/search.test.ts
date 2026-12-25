// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchBrowser } from "./search";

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

const QUERY = "feel-good public domain movie about 90 minutes";

beforeEach(() => {
  document.body.innerHTML =
    '<main id="stage"><div id="pet"></div><span id="askText"></span><button id="sound"></button>' +
    '<form id="ask"></form><section id="take"></section><div id="browser"></div>' +
    '<button id="quit"></button><p id="live"></p></main>';
  const stage = document.getElementById("stage") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { value: 1200 });
  Object.defineProperty(stage, "clientHeight", { value: 800 });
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
});

async function harness() {
  const { createSearch } = await import("./search");
  const events: string[] = [];
  const queries: string[] = [];
  let pressed!: () => void;
  const port: SearchBrowser = {
    open: async () => {
      events.push("open");
    },
    page: (id) => {
      events.push(`page ${id}`);
    },
    query: (part) => {
      queries.push(part);
    },
    cursor: async (spot, label) => {
      events.push(`cursor ${spot}${label ? ` ${label}` : ""}`);
    },
    working: (on) => {
      events.push(`working ${on}`);
    },
    playPressed: () => {
      events.push("play pressed waits");
      return new Promise<void>((resolve) => {
        pressed = resolve;
      });
    },
  };
  return { search: createSearch(port), events, queries, press: () => pressed() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("createSearch", () => {
  it("toList opens the browser, types the query and checks the list for the film's link", async () => {
    const h = await harness();
    const listed = h.search.toList();

    await vi.advanceTimersByTimeAsync(5000);
    await listed;

    expect(h.queries[0]).toBe("f");
    expect(h.queries).toContain(QUERY.slice(0, 20));
    expect(h.queries.at(-1)).toBe(QUERY);
    expect(h.events).toEqual([
      "open",
      "page start",
      "working true",
      "cursor search click the search box",
      "page results",
      "cursor list check a result",
      "page list",
      "cursor film check His Girl Friday",
    ]);
  });

  it("openFilm opens the film's page, and toCopy waits slowly, then leaves the watch page open with the cursors gone", async () => {
    const h = await harness();
    h.search.openFilm();
    expect(h.events).toEqual(["page film"]);

    const slow = vi.fn();
    const copied = h.search.toCopy(slow);
    expect(slow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1400);
    expect(slow).toHaveBeenCalledTimes(1);
    expect(h.events).toContain("page loading");
    expect(h.events).not.toContain("page watch");

    await vi.advanceTimersByTimeAsync(1000);
    await copied;
    expect(h.events.slice(1)).toEqual([
      "cursor copy open the free copy",
      "page loading",
      "page watch",
      "cursor null",
      "working false",
    ]);
  });

  it("pressPlay moves the agent's cursor to Play and presses it, and showFilm plays the title and takes the cursor away", async () => {
    const h = await harness();
    const pressed = h.search.pressPlay();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.events).toEqual(["play pressed waits", "cursor play"]);
    h.press();
    await pressed;

    h.search.showFilm();
    expect(h.events.slice(2)).toEqual(["page playing", "cursor null"]);
  });
});
