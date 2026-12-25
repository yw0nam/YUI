// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

async function open() {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query }));
  document.body.innerHTML =
    '<main id="stage"><section id="term"></section><div id="pet"></div>' +
    '<form id="ask"><span id="askText"></span><button type="submit"></button></form>' +
    '<section id="take"></section><p id="live"></p></main>';
  const kept: boolean[] = [];
  document.body.addEventListener("submit", (e) => kept.push(e.defaultPrevented));
  const { askSent } = await import("./ask");
  return {
    askSent,
    kept,
    text: document.getElementById("askText") as HTMLElement,
    send: document.querySelector("#ask button") as HTMLButtonElement,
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
});
