// @vitest-environment jsdom
/**
 * Tests for input-slots.ts — the shared clearance and lift glide of the speech bubble
 * over the input, the Ask chip and the command surfaces.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { attachAskChipClearance } from "./input-slots";

interface FakeAnimation {
  cancel: Mock;
  finished: Promise<void>;
}

interface Stage {
  root: HTMLElement;
  bubble: HTMLElement;
  layer: HTMLElement;
  slot: HTMLElement;
  animate: Mock;
  anims: FakeAnimation[];
  bottom: { px: number };
  lift: {
    liftAboveInput(offsetPx: number): void;
    resetPosition(): void;
  };
}

let stage: Stage;

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

function makeStage(): Stage {
  const root = document.createElement("div");
  root.className = "yui-ui";
  const bubble = document.createElement("div");
  bubble.className = "yui-bubble is-visible";
  const layer = document.createElement("div");
  layer.className = "yui-bubble__clearance";
  bubble.append(layer);
  const slot = document.createElement("div");
  slot.className = "yui-askchip-slot";
  root.append(bubble, slot);
  document.body.append(root);

  const anims: FakeAnimation[] = [];
  const animate = vi.fn(() => {
    const anim = { cancel: vi.fn(), finished: Promise.resolve() };
    anims.push(anim);
    return anim;
  });
  layer.animate = animate as unknown as Element["animate"];

  const bottom = { px: 120 };
  const lift = {
    liftAboveInput(offsetPx: number) {
      bubble.classList.add("is-above-input");
      bubble.style.setProperty("--yui-bubble-bottom", `${offsetPx}px`);
      bottom.px = offsetPx;
    },
    resetPosition() {
      bubble.classList.remove("is-above-input");
      bubble.style.removeProperty("--yui-bubble-bottom");
      bottom.px = 60;
    },
  };
  return { root, bubble, layer, slot, animate, anims, bottom, lift };
}

/** The bubble's settled bottom as the stylesheet computes it: the lift plus the Ask-chip clearance. */
function bottomOf(el: Element): string {
  if (el !== stage.bubble) return "0";
  return String(stage.bottom.px + (el.hasAttribute("data-clears-ask-chip") ? 24 : 0));
}

function addChip(): HTMLElement {
  const chip = document.createElement("div");
  chip.className = "yui-askchip";
  chip.hidden = true;
  stage.slot.append(chip);
  return chip;
}

function attach(): void {
  attachAskChipClearance(stage.slot, stage.bubble, stage.layer, stage.root, stage.lift);
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal("getComputedStyle", (el: Element) => ({
    bottom: bottomOf(el),
    transform: "none",
    getPropertyValue: (prop: string) =>
      prop === "--yui-dur" ? "200ms" : prop === "--yui-ease" ? "ease-out" : "",
  }));
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Ask chip clearance — one glide over the settled bottom", () => {
  it.each([
    ["the source stylesheet", "200ms"],
    ["the release build, whose minifier writes seconds", ".2s"],
  ])("glides for 200 ms with the token of %s", async (_name, token) => {
    vi.stubGlobal("getComputedStyle", (el: Element) => ({
      bottom: bottomOf(el),
      transform: "none",
      getPropertyValue: (prop: string) => (prop === "--yui-dur" ? token : ""),
    }));
    stage = makeStage();
    attach();
    const chip = addChip();
    await flush();

    chip.hidden = false;
    await flush();

    expect(stage.animate.mock.calls.map(([, options]) => options.duration)).toEqual([200]);
  });

  it("does not glide while the bubble is hidden", async () => {
    stage = makeStage();
    stage.bubble.hidden = true;
    attach();
    const chip = addChip();
    await flush();

    chip.hidden = false;
    await flush();

    expect({
      animate: stage.animate.mock.calls.length,
      flag: stage.bubble.hasAttribute("data-clears-ask-chip"),
    }).toEqual({ animate: 0, flag: true });
  });

  it("does not glide in the message window, whose input is in flow", async () => {
    stage = makeStage();
    stage.root.classList.add("yui-ui--message");
    attach();
    const chip = addChip();
    await flush();

    chip.hidden = false;
    await flush();

    expect({
      animate: stage.animate.mock.calls.length,
      flag: stage.bubble.hasAttribute("data-clears-ask-chip"),
    }).toEqual({ animate: 0, flag: true });
  });

  it("does not glide once the bubble has stepped aside for a command surface", async () => {
    stage = makeStage();
    stage.bubble.setAttribute("data-cmd-aside", "");
    attach();
    const chip = addChip();
    await flush();

    chip.hidden = false;
    await flush();

    expect({
      animate: stage.animate.mock.calls.length,
      flag: stage.bubble.hasAttribute("data-clears-ask-chip"),
    }).toEqual({ animate: 0, flag: true });
  });
});
