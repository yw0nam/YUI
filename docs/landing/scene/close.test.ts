// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenRect } from "../../../src/contract";
import type { Her } from "./her";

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

const FEET = { x: 200, y: 590 };
const OFF_WALL = 60;

function deferred() {
  let done = () => {};
  const promise = new Promise<void>((resolve) => {
    done = resolve;
  });
  return { promise, done };
}

async function open() {
  vi.resetModules();
  document.body.innerHTML =
    '<main id="stage"><div id="evening"></div><section id="browser"></section><div id="her"></div>' +
    '<div id="pet"></div><form id="ask"></form><button id="quit"></button>' +
    '<section id="take"></section><button id="sound"></button><p id="live"></p></main>';
  const stage = document.getElementById("stage") as HTMLElement;
  const size = { width: 1440, height: 900 };
  Object.defineProperty(stage, "clientWidth", { get: () => size.width });
  Object.defineProperty(stage, "clientHeight", { get: () => size.height });
  const browser = document.getElementById("browser") as HTMLElement;
  browser.getBoundingClientRect = () => {
    const [left = 0, top = 0] = (browser.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
    const right = left + Number.parseFloat(browser.style.width);
    const bottom = top + Number.parseFloat(browser.style.height);
    return { left, top, right, bottom, x: left, y: top } as DOMRect;
  };

  const { createBox } = await import("../her/box");
  const { placeWindow } = await import("./window");
  const { placeBrowser } = await import("./layout");
  const { createClose } = await import("./close");
  const at = placeBrowser();
  placeWindow(at.x, at.y);
  const box = createBox(document.getElementById("her") as HTMLElement, {
    x: browser.getBoundingClientRect().right + OFF_WALL - FEET.x,
    y: 900 - FEET.y,
    width: 400,
    height: 600,
  });
  const clips = deferred();
  const ownResize = deferred();
  let ownResizes = 0;
  let view: ScreenRect | null = null;
  const her = {
    box,
    renderer: {
      onTick: () => () => {},
      showFace: () => null,
      preloadMotion: () => clips.promise,
      setHeldPill: () => false,
      onHeldPill: () => () => {},
      setGazeAversion() {},
      setOrbit() {},
      setViewWindow: (next: ScreenRect | null) => {
        view = next;
      },
      getCharacterAnchor: () => FEET,
      getPerchProbe: () => ({ seatPx: FEET, charHpx: 356 }),
    },
    layoutInfo: () => null,
    resized: () => {
      ownResizes += 1;
      return ownResize.promise;
    },
  } as unknown as Her;
  const close = createClose(her);
  return {
    close,
    box,
    clips,
    ownResize,
    ownResizes: () => ownResizes,
    /** Her size on the page by her own window's height there; more than 1 while she is close. */
    closeness: async () => {
      const { herSize } = await import("./page");
      return view ? view.height / herSize().height : 1;
    },
    browser: () => browser.getBoundingClientRect(),
    resize(width: number, height: number) {
      Object.assign(size, { width, height });
      window.dispatchEvent(new Event("resize"));
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date", "performance", "requestAnimationFrame"],
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("createClose", () => {
  it("a resize while she is close has the browser on the page, keeps her close, and she goes back to its side", async () => {
    const h = await open();
    h.clips.done();
    const taking = h.close.port.take();
    await vi.advanceTimersByTimeAsync(1000);
    await taking;

    h.resize(844, 390);
    await vi.advanceTimersByTimeAsync(100);

    expect(h.browser().left).toBeGreaterThanOrEqual(0);
    expect(h.browser().right).toBeLessThanOrEqual(844);
    expect(h.browser().bottom).toBeLessThanOrEqual(390);
    expect(h.ownResizes()).toBe(0);
    expect(await h.closeness()).toBeGreaterThan(1.5);

    const back = h.close.port.giveBack();
    await vi.advanceTimersByTimeAsync(1000);
    await back;
    const { x, height } = h.box.rect();
    const share = height / 600;
    expect(x + FEET.x * share - h.browser().right).toBeCloseTo(OFF_WALL * share, 0);
  });

  it("a resize before she is close is her own; she comes close once it is over, and stays so on the next", async () => {
    const h = await open();
    const taking = h.close.port.take();
    h.resize(1200, 800);
    h.clips.done();
    await vi.advanceTimersByTimeAsync(100);
    expect(h.ownResizes()).toBe(1);
    expect(await h.closeness()).toBe(1);

    h.ownResize.done();
    await vi.advanceTimersByTimeAsync(1000);
    await taking;
    expect(await h.closeness()).toBeGreaterThan(1.5);

    h.resize(1440, 900);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.ownResizes()).toBe(1);
    expect(await h.closeness()).toBeGreaterThan(1.5);
  });
});
