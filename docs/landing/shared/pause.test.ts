// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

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
    '<main id="stage"><form id="ask"></form><button type="button" id="pause" aria-label="Pause the motion" aria-pressed="false">II</button></main>';
  await import("./pause");
  return {
    button: document.getElementById("pause") as HTMLButtonElement,
    form: document.getElementById("ask") as HTMLFormElement,
    stage: document.getElementById("stage") as HTMLElement,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("pause", () => {
  it("pressing the pause button turns the pause on and off, and the button state and the stage attribute follow", async () => {
    const { button, stage } = await open();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(stage.hasAttribute("data-paused")).toBe(false);

    button.click();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(stage.hasAttribute("data-paused")).toBe(true);

    button.click();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(stage.hasAttribute("data-paused")).toBe(false);
  });

  it("pressing Send turns the pause off", async () => {
    const { button, form, stage } = await open();
    button.click();
    expect(stage.hasAttribute("data-paused")).toBe(true);

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(stage.hasAttribute("data-paused")).toBe(false);
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });
});
