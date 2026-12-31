// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

async function open() {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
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
  document.body.innerHTML =
    '<main id="stage"><section id="term"></section><div id="pet"></div>' +
    '<form id="ask"><span id="askText"></span><button type="submit"></button></form>' +
    '<section id="take"></section><div id="browser"></div><button id="quit"></button>' +
    '<button id="sound" class="fade" aria-pressed="false"></button><p id="live"></p></main>';
  const stage = document.getElementById("stage") as HTMLElement;
  Object.defineProperty(stage, "clientWidth", { value: 1200 });
  Object.defineProperty(stage, "clientHeight", { value: 800 });
  const kept: boolean[] = [];
  document.body.addEventListener("submit", (e) => kept.push(e.defaultPrevented));
  const { askSent } = await import("./ask");
  return {
    askSent,
    kept,
    text: document.getElementById("askText") as HTMLElement,
    send: document.querySelector("#ask button") as HTMLButtonElement,
    sound: document.getElementById("sound") as HTMLButtonElement,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("askSent", () => {
  it("the first press on Send settles it, and neither that press nor a second one leaves the page", async () => {
    const { askSent, kept, text, send } = await open();
    const sent = askSent();

    expect(text.textContent).toBe("find us something to watch tonight");
    send.click();
    await sent;
    send.click();

    expect(kept).toEqual([true, true]);
  });

  it("asking shows the sound button", async () => {
    const { askSent, send, sound } = await open();
    expect(sound.classList.contains("on")).toBe(false);

    const sent = askSent();
    expect(sound.classList.contains("on")).toBe(true);
    send.click();
    await sent;
  });
});
