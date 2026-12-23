// @vitest-environment jsdom
/**
 * Tests for the speech bubble: dwell/scroll/markdown/aria behavior, driven
 * through createSurfaces (the mount that composes speech-bubble.ts).
 *
 * The bubble is height-capped (internal scroll), so the newest text must stay
 * visible — pushSpeech scrolls the bubble to its end after each update.
 * jsdom reports scrollHeight=0, so we stub it to assert the scroll behavior.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

// CSS imports are not handled in jsdom — mock them
vi.mock("../surfaces/surfaces.css", () => ({}));
vi.mock("../tokens.css", () => ({}));

import type { BubbleDisplay } from "../../settings/appearance/bubble-display-settings";
import { BUBBLE, INTERACTIVE_OVERLAY_SELECTORS } from "../surfaces/interactive-overlay";
import { createSurfaces } from "../surfaces/surfaces";
import { noTool } from "../surfaces/test-helpers";
import { type BubbleLook, createSpeechBubble } from "./speech-bubble";

const TOOLS_SELECTOR = `${BUBBLE} .yui-bubble__tools button`;
const BOX_SELECTOR = `${BUBBLE} .yui-bubble__box`;
const SPEECH_ACTION_SELECTOR = `${BUBBLE} .yui-bubble__speech-action button`;
const BACKLOG_TOGGLE_SELECTOR = `${BUBBLE} .yui-bubble__backlog-toggle:not([hidden])`;
const BACKLOG_PANEL_SELECTOR = `${BUBBLE} .yui-bubble__backlog:not([hidden])`;
const RECEDED_BACKLOG_TOGGLE_SELECTOR =
  ".yui-bubble.is-receded:not([data-cmd-aside]) .yui-bubble__backlog-toggle:not([hidden])";
const RECEDED_BACKLOG_PANEL_SELECTOR =
  ".yui-bubble.is-receded:not([data-cmd-aside]) .yui-bubble__backlog:not([hidden])";

// The edge buttons, the box, the speech action button and the backlog take OS pointer events; markdown links do not.
describe("hit-test registration", () => {
  it("lists the tools, the box, the speech action button and the backlog, no per-link entries", () => {
    expect(INTERACTIVE_OVERLAY_SELECTORS).toContain(TOOLS_SELECTOR);
    const bubbleEntries = INTERACTIVE_OVERLAY_SELECTORS.filter((s) => s.includes("yui-bubble"));
    expect(bubbleEntries).toEqual([
      TOOLS_SELECTOR,
      BOX_SELECTOR,
      SPEECH_ACTION_SELECTOR,
      BACKLOG_TOGGLE_SELECTOR,
      BACKLOG_PANEL_SELECTOR,
      RECEDED_BACKLOG_TOGGLE_SELECTOR,
      RECEDED_BACKLOG_PANEL_SELECTOR,
    ]);
  });
});

// A line shows whole under reduced motion, so the blocks about rendering, scrolling and dwell see each delta at once.
// The typing block lifts this to watch speech type out.
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function makeSurfaces() {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  const s = createSurfaces({ tool: noTool, mount });
  return { s, mount };
}

describe("pushSpeech — auto-scroll to newest line", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function scroller(): HTMLElement {
    return mount.querySelector(".yui-bubble__scroll") as HTMLElement;
  }

  function stub(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: clientHeight, configurable: true });
  }

  it("scrolls the bubble to the bottom after pushSpeech", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 240, 240); // scrollTop 0 → at the bottom before the delta
    s.pushSpeech("A long line that overflows the capped bubble height.");
    expect(scrollEl.scrollTop).toBe(240);
  });

  it("keeps a box that sat at its end scrolled to its end when the opening input shrinks its cap", () => {
    s.beginSpeech();
    s.pushSpeech("A reply that fits the box until the input opens.");
    s.endSpeech();
    const scrollEl = scroller();
    const bubbleEl = mount.querySelector<HTMLElement>(".yui-bubble")!;
    Object.defineProperty(scrollEl, "scrollHeight", { value: 195, configurable: true });
    Object.defineProperty(scrollEl, "clientHeight", {
      get: () => (bubbleEl.classList.contains("is-above-input") ? 166 : 195),
      configurable: true,
    });

    s.summonInput();

    expect(scrollEl.scrollTop).toBe(195);
  });

  it("re-scrolls to the new end as more text arrives", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 240, 240);
    s.pushSpeech("First chunk.");
    expect(scrollEl.scrollTop).toBe(240);

    vi.advanceTimersByTime(50);
    stub(scrollEl, 480, 240);
    s.pushSpeech(" Second chunk that grows the content further.");
    expect(scrollEl.scrollTop).toBe(480);
  });
});

describe("pushSpeech — scroll pinning respects the user's scroll position", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function scroller(): HTMLElement {
    return mount.querySelector(".yui-bubble__scroll") as HTMLElement;
  }

  function stub(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: clientHeight, configurable: true });
  }

  it("preserves scrollTop when the user has scrolled up to re-read", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 240, 240);
    s.pushSpeech("Long overflowing reply.");
    expect(scrollEl.scrollTop).toBe(240); // pinned while at the bottom

    // user scrolls up to re-read
    scrollEl.scrollTop = 0;
    vi.advanceTimersByTime(50);
    stub(scrollEl, 480, 240);
    s.pushSpeech(" More text arrives.");
    expect(scrollEl.scrollTop).toBe(0); // not yanked back down
  });

  it("keeps pinning while the user stays at the bottom", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 240, 240);
    s.pushSpeech("First chunk.");
    expect(scrollEl.scrollTop).toBe(240);

    vi.advanceTimersByTime(50);
    stub(scrollEl, 480, 240);
    s.pushSpeech(" Second chunk.");
    expect(scrollEl.scrollTop).toBe(480);
  });

  it("treats within-8px of the bottom as pinned", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 480, 240);
    scrollEl.scrollTop = 234; // 480 - 234 - 240 = 6px from the bottom
    s.pushSpeech("More.");
    expect(scrollEl.scrollTop).toBe(480);
  });

  it("does not yank endSpeech either when the user is reading above", () => {
    s.beginSpeech();
    const scrollEl = scroller();
    stub(scrollEl, 480, 240);
    s.pushSpeech("Long overflowing reply.");
    scrollEl.scrollTop = 0;
    s.endSpeech();
    expect(scrollEl.scrollTop).toBe(0);
  });
});

describe("aria-live — announce once per utterance on settle, not per delta", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }

  function liveRegion(): HTMLElement | null {
    return mount.querySelector(".yui-bubble__sr");
  }

  it("the streaming bubble itself is NOT a live region", () => {
    expect(bubble().getAttribute("aria-live")).toBeNull();
    expect(bubble().getAttribute("role")).not.toBe("status");
  });

  it("provides a separate polite live region for speech", () => {
    const sr = liveRegion();
    expect(sr).not.toBeNull();
    expect(sr!.getAttribute("role")).toBe("status");
    expect(sr!.getAttribute("aria-live")).toBe("polite");
  });

  it("stream deltas do not touch the live region; endSpeech announces the full text once", () => {
    const sr = liveRegion()!;
    s.beginSpeech();
    s.pushSpeech("Hello");
    s.pushSpeech(" there");
    expect(sr.textContent).toBe(""); // nothing announced mid-stream

    s.endSpeech();
    expect(sr.textContent).toBe("Hello there");
  });

  it("announces on endSpeech even when the fade is deferred for TTS", () => {
    const sr = liveRegion()!;
    s.beginSpeech();
    s.pushSpeech("Deferred speech");
    s.endSpeech({ defer: true });
    expect(sr.textContent).toBe("Deferred speech");
  });

  it("does not re-mutate the live region when endSpeech fires again for the same text", () => {
    const sr = liveRegion()!;
    s.beginSpeech();
    s.pushSpeech("Barge-in target");
    s.endSpeech({ defer: true }); // stream end defers the fade for TTS
    const announced = sr.firstChild;
    expect(announced).not.toBeNull();

    s.endSpeech(); // barge-in interrupt re-fires endSpeech with unchanged text
    expect(sr.firstChild).toBe(announced); // same node — no re-announcement mutation
  });

  it("clears the announcement when a new utterance begins", () => {
    const sr = liveRegion()!;
    s.beginSpeech();
    s.pushSpeech("First");
    s.endSpeech();
    expect(sr.textContent).toBe("First");

    s.beginSpeech();
    expect(sr.textContent).toBe("");
  });
});

describe("speech-bubble hide fallback", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function opacityTransitionEnd(el: HTMLElement): void {
    const event = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(event, "propertyName", { value: "opacity", configurable: true });
    el.dispatchEvent(event);
  }

  it("hideSpeech settles after 400ms without transitionend and repeated stray hides stay harmless", () => {
    const bubble = mount.querySelector(".yui-bubble") as HTMLElement;
    s.beginSpeech();

    s.hideSpeech();
    s.hideSpeech();
    expect(bubble.hidden).toBe(false);

    vi.advanceTimersByTime(400);
    expect(bubble.hidden).toBe(true);

    s.beginSpeech();
    bubble.classList.add("is-visible");
    opacityTransitionEnd(bubble);
    expect(bubble.hidden).toBe(false);
  });
});

describe("dispose — cancels an in-flight fade fallback", () => {
  it("stops the 400ms fallback from mutating the bubble after teardown mid-fade", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const s = createSurfaces({ tool: noTool, mount });
    const bubbleEl = mount.querySelector(".yui-bubble") as HTMLElement;

    s.beginSpeech();
    s.hideSpeech(); // arms the 400ms fade fallback
    s.dispose();
    vi.advanceTimersByTime(400); // fallback would fire here if not cancelled

    expect(bubbleEl.hidden).toBe(false);

    vi.useRealTimers();
    mount.remove();
  });
});

describe("beginSpeech — a new line outlives the previous hide's fade", () => {
  it("ignores the old hide's opacity transitionend before the new reveal's frame", async () => {
    const { s, mount } = makeSurfaces();
    const bubble = mount.querySelector<HTMLElement>(".yui-bubble")!;
    const text = (): string | null => mount.querySelector(".yui-bubble__text")?.textContent ?? null;
    try {
      s.beginSpeech();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      s.pushSpeech("First.");
      s.hideSpeech();

      s.beginSpeech();
      s.pushSpeech("Second.");
      // The old fade's end can land before the new reveal's frame.
      const end = new Event("transitionend") as TransitionEvent & { propertyName: string };
      Object.defineProperty(end, "propertyName", { value: "opacity", configurable: true });
      bubble.dispatchEvent(end);

      expect({ hidden: bubble.hidden, text: text() }).toEqual({ hidden: false, text: "Second." });

      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect({ hidden: bubble.hidden, visible: bubble.classList.contains("is-visible") }).toEqual({
        hidden: false,
        visible: true,
      });
    } finally {
      s.dispose();
      mount.remove();
    }
  });
});

describe("pushSpeech — is-scrollable toggle (top-fade only when overflowing)", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }
  function scroller(): HTMLElement {
    return mount.querySelector(".yui-bubble__scroll") as HTMLElement;
  }

  function stub(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: clientHeight, configurable: true });
  }

  it("does NOT mark a short (non-overflowing) bubble scrollable — first line stays unfaded", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 40, 40); // content fits — no overflow
    s.pushSpeech("Short reply.");
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(false);
  });

  it("marks an overflowing bubble scrollable so the top fade applies", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 480, 240); // content overflows the capped height
    s.pushSpeech("A very long reply that exceeds the capped bubble height.");
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(true);
  });

  it("clears is-scrollable when content shrinks back to fitting", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 480, 240);
    s.pushSpeech("Long overflowing reply.");
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(true);

    s.beginSpeech(); // replace-on-new resets content
    stub(scroller(), 40, 40);
    s.pushSpeech("Short.");
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(false);
  });
});

describe("dwell-pause on hover", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount, dwellMs: 5000 });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }
  function scroller(): HTMLElement {
    return mount.querySelector(".yui-bubble__scroll") as HTMLElement;
  }

  function stub(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true });
    Object.defineProperty(el, "clientHeight", { value: clientHeight, configurable: true });
  }

  it("pauses the dwell while hovering an overflowing bubble", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 480, 240); // overflows the capped height
    s.pushSpeech("A very long reply that exceeds the capped bubble height.");
    s.endSpeech();
    expect(bubbleEl.classList.contains("is-visible")).toBe(true); // precondition
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(true);

    bubbleEl.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(6000);
    expect(bubbleEl.classList.contains("is-visible")).toBe(true); // still reading
  });

  it("resumes the dwell when the pointer leaves", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 480, 240);
    s.pushSpeech("A very long reply that exceeds the capped bubble height.");
    s.endSpeech();

    bubbleEl.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(6000);
    expect(bubbleEl.classList.contains("is-visible")).toBe(true); // paused

    bubbleEl.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(6000);
    expect(bubbleEl.classList.contains("is-visible")).toBe(false); // resumed → hidden
  });

  it("does NOT pause for a short (non-overflowing) bubble", () => {
    s.beginSpeech();
    const bubbleEl = bubble();
    stub(scroller(), 40, 40); // fits — not scrollable
    s.pushSpeech("Short reply.");
    s.endSpeech();
    expect(bubbleEl.classList.contains("is-scrollable")).toBe(false);

    bubbleEl.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(6000);
    expect(bubbleEl.classList.contains("is-visible")).toBe(false); // hover did not pause
  });
});

describe("endSpeech — deferred dwell for TTS playback", () => {
  const DWELL = 5000;
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount, dwellMs: DWELL });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }

  it("does not auto-hide while deferred, even past the dwell window", () => {
    s.beginSpeech();
    s.pushSpeech("Long answer that is still being spoken aloud.");
    s.endSpeech({ defer: true });
    // way past the fixed dwell — bubble must remain visible while TTS plays.
    vi.advanceTimersByTime(DWELL * 3);
    expect(bubble().classList.contains("is-visible")).toBe(true);
    expect(bubble().hidden).toBe(false);
  });

  it("applies the dwell→fade only after finishSpeech() releases the hold", () => {
    s.beginSpeech();
    s.pushSpeech("Spoken line.");
    s.endSpeech({ defer: true });
    vi.advanceTimersByTime(DWELL * 2);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.finishSpeech(); // playback ended → now dwell, then fade
    expect(bubble().classList.contains("is-visible")).toBe(true); // dwell not elapsed
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-visible")).toBe(false); // faded
  });

  it("non-deferred endSpeech() still fixed-dwell fades (fallback path unchanged)", () => {
    s.beginSpeech();
    s.pushSpeech("No TTS this turn.");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("finishSpeech() is a no-op when the bubble is already hidden", () => {
    expect(() => s.finishSpeech()).not.toThrow();
    expect(bubble().hidden).toBe(true);
  });
});

describe("break-off — the bubble parks the interrupted line and restores it", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const text = () => mount.querySelector(".yui-bubble__text")?.textContent;
  const bubble = () => mount.querySelector(".yui-bubble") as HTMLElement;

  it("restores the parked line whole after the interjection and the resume line", () => {
    s.beginSpeech();
    s.pushSpeech("The interrupted line.");
    s.endSpeech();
    s.beginSpeech(undefined, { aside: true, parks: "new" });
    s.pushSpeech("One moment.");
    s.endSpeech();
    s.beginSpeech(undefined, { aside: true, parks: "keep" });
    s.pushSpeech("Where was I?");
    s.endSpeech();
    expect(text()).toBe("Where was I?");

    s.restoreSpeech();
    expect(text()).toBe("The interrupted line.");

    // A non-parking begin drops the park, so the later restore leaves the new line as it is.
    s.beginSpeech(undefined, { aside: true, parks: "new" });
    s.pushSpeech("One moment again.");
    s.endSpeech();
    s.beginSpeech();
    s.pushSpeech("The next line.");
    s.endSpeech();
    s.restoreSpeech();
    expect(text()).toBe("The next line.");
  });

  it("parks the line showing when a new break-off starts over an old park", () => {
    s.beginSpeech();
    s.pushSpeech("The first interrupted line.");
    s.endSpeech();
    // The first break-off ends with nothing queued, so no restore runs and its park stays.
    s.beginSpeech(undefined, { aside: true, parks: "new" });
    s.pushSpeech("One moment.");
    s.endSpeech();
    s.beginSpeech(undefined, { aside: true, parks: "new" });
    s.pushSpeech("Actually, this one.");
    s.endSpeech();

    s.restoreSpeech();

    expect(text()).toBe("One moment.");
  });

  it("keeps a restored line held until its deferred playback finishes", () => {
    s.beginSpeech();
    s.pushSpeech("Spoken line.");
    s.endSpeech({ defer: true });
    s.beginSpeech(undefined, { aside: true, parks: "new" });
    s.pushSpeech("One moment.");
    s.endSpeech();

    s.restoreSpeech();
    expect(text()).toBe("Spoken line.");
    vi.advanceTimersByTime(15000);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.finishSpeech();
    vi.advanceTimersByTime(5000);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });
});

describe("speech actions — in-place buttons under the speech text", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  function actionButton(): HTMLButtonElement | null {
    return mount.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button");
  }

  it("renders each action as a button in order, the first one soft, outside the scroller, and runs only the clicked one", () => {
    const first = vi.fn();
    const second = vi.fn();
    s.beginSpeech();
    s.pushSpeech("Hi. Press the hotkey to talk.");
    s.endSpeech();
    s.showSpeechActions([
      { label: "Hear the controls", onClick: first },
      { label: "Hear what she can do", onClick: second },
    ]);

    const slot = mount.querySelector<HTMLElement>(".yui-bubble__speech-action")!;
    const buttons = [...slot.querySelectorAll("button")];
    expect(buttons.map((b) => [b.type, b.textContent, b.dataset.variant])).toEqual([
      ["button", "Hear the controls", "soft"],
      ["button", "Hear what she can do", "quiet"],
    ]);
    expect(mount.querySelector(".yui-bubble__scroll")!.contains(slot)).toBe(false);
    buttons[1]!.click();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("renders a busy action as a disabled button whose click does nothing", () => {
    const onClick = vi.fn();
    s.beginSpeech();
    s.pushSpeech("hint");
    s.endSpeech();
    s.showSpeechActions([{ label: "Connecting…", busy: true, onClick }]);
    const button = actionButton()!;

    button.dispatchEvent(new MouseEvent("click"));

    expect([button.disabled, button.textContent]).toEqual([true, "Connecting…"]);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("clears the action when new speech replaces it — a click afterwards does nothing", () => {
    const onClick = vi.fn();
    s.beginSpeech();
    s.pushSpeech("hint");
    s.endSpeech();
    s.showSpeechActions([{ label: "Open Connection", onClick }]);
    const button = actionButton()!;

    s.beginSpeech();
    s.pushSpeech("a later utterance");
    s.endSpeech();

    expect(actionButton()).toBeNull();
    button.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("replaces the buttons when a new list is shown — focus leaves the old one", () => {
    s.beginSpeech();
    s.pushSpeech("hint");
    s.endSpeech();
    s.showSpeechActions([{ label: "Open Connection", onClick: vi.fn() }]);
    const old = actionButton()!;
    old.focus();
    expect(document.activeElement).toBe(old);

    s.showSpeechActions([{ label: "Open Connection", onClick: vi.fn() }]);

    const fresh = actionButton()!;
    expect([mount.contains(old), fresh === old, document.activeElement === fresh]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("clears the action when the speech hides", () => {
    s.beginSpeech();
    s.pushSpeech("hint");
    s.endSpeech();
    s.showSpeechActions([{ label: "Open Connection", onClick: vi.fn() }]);

    s.hideSpeech();

    expect(actionButton()).toBeNull();
  });
});

describe("speech action — the bubble holds while an action is shown", () => {
  const DWELL = 5000;
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount, dwellMs: DWELL });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }

  it("is still visible past the dwell while an action is shown", () => {
    s.beginSpeech();
    s.pushSpeech("I have no backend yet.");
    s.endSpeech();
    s.showSpeechActions([{ label: "Open Connection", onClick: vi.fn() }]);

    vi.advanceTimersByTime(DWELL * 3);
    expect(bubble().classList.contains("is-visible")).toBe(true);
    expect(bubble().hidden).toBe(false);
  });

  it("takes the normal dwell again once the actions are dropped", () => {
    s.beginSpeech();
    s.pushSpeech("I have no backend yet.");
    s.endSpeech();
    s.showSpeechActions([
      { label: "Hear the controls", onClick: vi.fn() },
      { label: "Hear what she can do", onClick: vi.fn() },
    ]);
    vi.advanceTimersByTime(DWELL * 3);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.showSpeechActions([]);
    expect(mount.querySelectorAll(".yui-bubble__speech-action button")).toHaveLength(0);
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });
});

describe("speech action — of one line, for a time", () => {
  const DWELL = 5000;
  const LINE = { turn_id: "t1", event_name: "focus.break_ended" };
  const OTHER = { turn_id: "t2", event_name: "signals.catchup" };
  const ASK = [{ label: "Another 25 min", onClick: () => {} }];
  const FIX = [{ label: "Fix it", onClick: () => {} }];
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  let display: BubbleDisplay;

  beforeEach(() => {
    vi.useFakeTimers();
    display = "recede";
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      compact: true,
      bubbleDisplay: () => display,
      voiceAvailable: () => true,
    });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const say = (identity?: typeof LINE, opts?: { aside: true; parks: "new" }): void => {
    s.beginSpeech(identity, opts);
    s.pushSpeech("Shall we?", identity);
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: true, failed: false });
  };
  const sayAside = (parks?: "new"): void => {
    s.beginSpeech(undefined, { aside: true, ...(parks && { parks }) });
    s.pushSpeech("Hmm.");
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: true, failed: false });
  };
  const labels = (): (string | null)[] =>
    [...mount.querySelectorAll(".yui-bubble__speech-action button")].map((b) => b.textContent);
  const isVisible = (): boolean =>
    mount.querySelector(".yui-bubble")!.classList.contains("is-visible");
  const text = (): string | null => mount.querySelector(".yui-bubble__text")!.textContent;

  it("shows them for the line it holds, and in Voice only reveals no other line for them", () => {
    display = "voice_only";
    say(OTHER);
    s.showSpeechActions(ASK, { for: LINE });
    const other = [labels(), isVisible()];

    say(LINE);
    s.showSpeechActions(ASK, { for: LINE });
    vi.advanceTimersByTime(20);

    expect([other, [labels(), isVisible()]]).toEqual([
      [[], false],
      [["Another 25 min"], true],
    ]);
  });

  it("shows them for a line that came back after another was said over it", () => {
    say(LINE);
    say(undefined, { aside: true, parks: "new" });
    s.showSpeechActions(ASK, { for: LINE });
    const over = labels();

    s.restoreSpeech();
    s.showSpeechActions(ASK, { for: LINE });

    expect([over, labels()]).toEqual([[], ["Another 25 min"]]);
  });

  it.each([
    ["a filler", undefined, "recede"],
    ["an Ask card's line", "new", "recede"],
    ["a filler kept until dismissed", undefined, "keep"],
    ["a filler in Voice only", undefined, "voice_only"],
  ] as const)("the line they are tied to comes back with them once %s is over", (_name, parks, mode) => {
    display = mode;
    say(LINE);
    s.showSpeechActions(ASK, { for: LINE });
    sayAside(parks);
    const over = [text(), labels()];

    vi.advanceTimersByTime(DWELL + 2000);

    expect([over, [text(), labels(), isVisible()]]).toEqual([
      ["Hmm.", []],
      ["Shall we?", ["Another 25 min"], true],
    ]);
  });

  it.each([
    ["and they are back for the rest of it", 30_000, ["Another 25 min"]],
    ["and they do not come back once it is out", 57_000, []],
  ])("their time runs on while an aside covers them, %s", (_name, coveredAt, back) => {
    say(LINE);
    s.showSpeechActions(ASK, { for: LINE, expiresMs: 60_000 });
    vi.advanceTimersByTime(coveredAt);
    sayAside();
    vi.advanceTimersByTime(DWELL + 100);
    const after = labels();

    vi.advanceTimersByTime(60_000 - coveredAt + 2000);

    expect([after, labels(), isVisible()]).toEqual([back, [], false]);
  });

  it.each([
    ["they are withdrawn", () => s.showSpeechActions([], { for: LINE })],
    ["the user sends a message", () => s.quoteUser({ text: "hi", via: "text", images: 0 })],
    ["her next line begins", () => say(OTHER)],
    ["the bubble is closed", () => s.hideSpeech()],
  ])("they do not come back when %s while an aside covers them", (_name, meanwhile) => {
    say(LINE);
    s.showSpeechActions(ASK, { for: LINE });
    sayAside();
    meanwhile();
    s.settleQuote();
    vi.advanceTimersByTime(DWELL + 100);

    expect(labels()).toEqual([]);
  });

  it("an empty list for a line drops only that line's, and leaves a dwell alone when none show", () => {
    say(OTHER);
    s.showSpeechActions(FIX);
    s.showSpeechActions([], { for: LINE });
    const kept = labels();

    s.showSpeechActions([], { for: OTHER });
    const dropped = labels();
    s.showSpeechActions([], { for: OTHER });
    s.showSpeechActions([]);
    vi.advanceTimersByTime(DWELL + 2000);

    expect([kept, dropped, isVisible()]).toEqual([["Fix it"], [], false]);
  });

  it("drops them once they expire, not the ones that replaced them, and the bubble takes its dwell", () => {
    say(LINE);
    s.showSpeechActions(ASK, { expiresMs: 60_000 });
    s.showSpeechActions(FIX);
    vi.advanceTimersByTime(60_000);
    const replaced = labels();
    s.showSpeechActions(ASK, { expiresMs: 60_000 });
    vi.advanceTimersByTime(59_999);
    const before = labels();
    vi.advanceTimersByTime(1);
    const after = [labels(), isVisible()];
    vi.advanceTimersByTime(DWELL + 2000);

    expect([replaced, before, after, isVisible()]).toEqual([
      ["Fix it"],
      ["Another 25 min"],
      [[], true],
      false,
    ]);
  });
});

describe("pushSpeech — full markdown rendering", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  it("renders plain text delta as text content", () => {
    s.beginSpeech();
    s.pushSpeech("Hello world");
    const text = mount.querySelector(".yui-bubble__text");
    expect(text?.textContent).toBe("Hello world");
  });

  it("renders **bold** markdown inside the speech bubble", () => {
    s.beginSpeech();
    s.pushSpeech("Say **hi** now");
    const strong = mount.querySelector(".yui-bubble__text strong");
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toBe("hi");
  });

  it("renders a markdown list inside the speech bubble", () => {
    s.beginSpeech();
    s.pushSpeech("- one\n- two");
    const items = mount.querySelectorAll(".yui-bubble__text li");
    expect(items).toHaveLength(2);
  });

  it("renders a markdown link inside the speech bubble", () => {
    s.beginSpeech();
    s.pushSpeech("See [docs](https://example.com)");
    const a = mount.querySelector(".yui-bubble__text a");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("https://example.com");
    expect(a?.textContent).toBe("docs");
  });

  it("renders a markdown image inside the speech bubble", () => {
    s.beginSpeech();
    s.pushSpeech("![Cat](https://example.com/cat.png)");
    const img = mount.querySelector(".yui-bubble__text img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://example.com/cat.png");
    expect(img?.getAttribute("alt")).toBe("Cat");
  });

  it("does not render <script> injected via speech delta", () => {
    s.beginSpeech();
    s.pushSpeech("<script>alert(1)</script>");
    const script = mount.querySelector(".yui-bubble__text script");
    expect(script).toBeNull();
  });

  it("accumulates multiple pushSpeech deltas", () => {
    s.beginSpeech();
    s.pushSpeech("Hello ");
    s.pushSpeech("world");
    s.endSpeech();
    const text = mount.querySelector(".yui-bubble__text");
    expect(text?.textContent).toContain("Hello");
    expect(text?.textContent).toContain("world");
  });
});

describe("pushSpeech — throttled markdown rendering", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  it("throttles rapid deltas and flushes the complete text in endSpeech", () => {
    const deltas = Array.from({ length: 20 }, (_, i) => `chunk-${i} `);
    const expected = deltas.join("");

    s.beginSpeech();
    for (const delta of deltas) s.pushSpeech(delta);

    expect(mount.querySelector(".yui-bubble__text")?.textContent).not.toBe(expected);

    s.endSpeech();

    expect(mount.querySelector(".yui-bubble__sr")?.textContent).toBe(expected);
    expect(mount.querySelector(".yui-bubble__text")?.textContent).toBe(expected);
  });

  it("keeps a finished paragraph's node while the next one types", () => {
    s.beginSpeech();
    s.pushSpeech("First paragraph.\n\nSecond");
    vi.advanceTimersByTime(100);
    const first = mount.querySelector(".yui-bubble__text p");
    s.pushSpeech(" paragraph grows.");
    vi.advanceTimersByTime(100);

    expect(mount.querySelector(".yui-bubble__text")?.textContent).toBe(
      "First paragraph.\nSecond paragraph grows.",
    );
    expect(mount.querySelector(".yui-bubble__text p")).toBe(first);
  });
});

describe("close button — dismiss the bubble by hand", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount, dwellMs: 5000 });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }
  function closeBtn(): HTMLButtonElement {
    return mount.querySelector(".yui-bubble__close") as HTMLButtonElement;
  }

  it("renders a labelled icon close button on the bubble's edge, outside the box", () => {
    const tools = mount.querySelector(".yui-bubble__tools") as HTMLElement;
    const box = mount.querySelector(".yui-bubble__box") as HTMLElement;
    expect(tools.contains(closeBtn())).toBe(true);
    expect(box.contains(tools)).toBe(false);
    expect(closeBtn().querySelector("svg")).not.toBeNull();
    expect(closeBtn().textContent?.trim()).toBe("");
    expect(closeBtn().getAttribute("aria-label")).toBe("Dismiss speech bubble");
  });

  // The pet window is click-through wherever nothing interactive sits, so the button must be a
  // registered hit-test target — otherwise the OS never delivers the hover or the click.
  it("is registered as an interactive overlay target while the bubble shows", () => {
    expect(mount.querySelectorAll(TOOLS_SELECTOR)).toHaveLength(0);

    s.beginSpeech();
    s.pushSpeech("Hello.");
    s.endSpeech();

    expect([...mount.querySelectorAll(TOOLS_SELECTOR)]).toContain(closeBtn());
  });

  it("clicking it hides the bubble immediately, without waiting for dwell", () => {
    s.beginSpeech();
    s.pushSpeech("Hello.");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);

    closeBtn().click();
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("stays dismissed when the rest of the stream arrives", () => {
    s.beginSpeech();
    s.pushSpeech("First half");
    closeBtn().click();

    s.pushSpeech(" and second half.");
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("shows again on the next utterance", () => {
    s.beginSpeech();
    s.pushSpeech("Dismissed.");
    closeBtn().click();

    s.beginSpeech();
    s.pushSpeech("Next one.");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);
    expect(bubble().textContent).toContain("Next one.");
  });

  it("clicking it dismisses a bubble whose fade is deferred for playback", () => {
    s.beginSpeech();
    s.pushSpeech("Long spoken reply.");
    s.endSpeech({ defer: true });
    vi.advanceTimersByTime(60000);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    closeBtn().click();
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });
});

describe("bubbleDisplay — keep until dismissed and live mode changes", () => {
  const DWELL = 5000;
  let mount: HTMLElement;
  let mode: BubbleDisplay;
  let listeners: Set<() => void>;
  let s: ReturnType<typeof createSurfaces>;

  function setMode(next: BubbleDisplay): void {
    mode = next;
    for (const cb of [...listeners]) cb();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    mode = "keep";
    listeners = new Set();
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      bubbleDisplay: () => mode,
      subscribeBubbleDisplay: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  function bubble(): HTMLElement {
    return mount.querySelector(".yui-bubble") as HTMLElement;
  }

  it("never arms the dwell fade while on", () => {
    s.beginSpeech();
    s.pushSpeech("Stay put.");
    s.endSpeech();

    vi.advanceTimersByTime(DWELL * 10);
    expect(bubble().classList.contains("is-visible")).toBe(true);
  });

  it("marks the held bubble so its close button stays visible", () => {
    s.beginSpeech();
    s.pushSpeech("Stay put.");
    expect(bubble().classList.contains("is-held")).toBe(false);

    s.endSpeech();
    expect(bubble().classList.contains("is-held")).toBe(true);

    s.beginSpeech();
    expect(bubble().classList.contains("is-held")).toBe(false);
  });

  it("marks the bubble held as soon as her line ends, before the turn settles", () => {
    s.quoteUser({ text: "How are you?", images: 0, via: "text" });
    s.beginSpeech();
    s.pushSpeech("Her line.");
    expect(bubble().classList.contains("is-held")).toBe(false);

    s.endSpeech();

    expect(bubble().classList.contains("is-held")).toBe(true);
  });

  it("finishSpeech does not release a deferred bubble into dwell while on", () => {
    s.beginSpeech();
    s.pushSpeech("Stay put.");
    s.endSpeech({ defer: true });
    s.finishSpeech();

    vi.advanceTimersByTime(DWELL * 10);
    expect(bubble().classList.contains("is-visible")).toBe(true);
  });

  it("the close button still dismisses it", () => {
    s.beginSpeech();
    s.pushSpeech("Stay put.");
    s.endSpeech();
    vi.advanceTimersByTime(DWELL * 10);

    (mount.querySelector(".yui-bubble__close") as HTMLButtonElement).click();
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("new speech replaces the held bubble", () => {
    s.beginSpeech();
    s.pushSpeech("First.");
    s.endSpeech();
    vi.advanceTimersByTime(DWELL * 10);

    s.beginSpeech();
    s.pushSpeech("Second.");
    s.endSpeech();
    expect(bubble().textContent).toContain("Second.");
    expect(bubble().textContent).not.toContain("First.");
  });

  it("falls back to the dwell fade when off", () => {
    setMode("recede");
    s.beginSpeech();
    s.pushSpeech("Transient.");
    s.endSpeech();

    vi.advanceTimersByTime(DWELL + 100);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("switching keep off releases a held bubble into dwell, and switching keep on cancels an armed dwell", () => {
    s.beginSpeech();
    s.pushSpeech("Live switch.");
    s.endSpeech();
    expect(bubble().classList.contains("is-held")).toBe(true);

    setMode("recede");
    expect(bubble().classList.contains("is-held")).toBe(false);

    vi.advanceTimersByTime(DWELL / 2);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    setMode("keep");
    expect(bubble().classList.contains("is-held")).toBe(true);

    vi.advanceTimersByTime(DWELL * 2);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    setMode("recede");
    vi.advanceTimersByTime(DWELL + 100);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });
});

// The pop-out button rides beside the dismiss button so the one bubble carries both exits:
// close this utterance, or move speech into the message window for good.
describe("pop-out button — moving speech to the message window", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  let onPop: Mock<() => void>;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.appendChild(mount);
    onPop = vi.fn<() => void>();
    s = createSurfaces({ tool: noTool, mount, onPop });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
  });

  const bubble = (): HTMLElement => mount.querySelector(".yui-bubble") as HTMLElement;
  const popBtn = (): HTMLButtonElement =>
    mount.querySelector(".yui-bubble__pop") as HTMLButtonElement;

  it("renders a labelled icon pop button beside the close button", () => {
    const tools = mount.querySelector(".yui-bubble__tools") as HTMLElement;
    expect(bubble().contains(tools)).toBe(true);
    expect(tools.contains(popBtn())).toBe(true);
    expect(popBtn().querySelector("svg")).not.toBeNull();
    expect(popBtn().textContent?.trim()).toBe("");
    expect(popBtn().getAttribute("aria-label")).toBe("Move speech to the message window");
  });

  it("is registered as an interactive overlay target while the bubble shows", () => {
    expect(mount.querySelectorAll(TOOLS_SELECTOR)).toHaveLength(0);

    s.beginSpeech();
    s.pushSpeech("Hello.");
    s.endSpeech();

    expect([...mount.querySelectorAll(TOOLS_SELECTOR)]).toContain(popBtn());
  });

  it("reports the pop request on click", () => {
    popBtn().click();
    expect(onPop).toHaveBeenCalledTimes(1);
  });
});

describe("typing — speech types out", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    ({ s, mount } = makeSurfaces());
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const text = () => mount.querySelector(".yui-bubble__text")?.textContent;

  it("a click on the box shows the whole received line while it types", () => {
    s.beginSpeech();
    s.pushSpeech("Hello there");
    vi.advanceTimersByTime(100);
    expect(text()).toBe("He");
    mount.querySelector<HTMLElement>(".yui-bubble__box")!.click();
    expect(text()).toBe("Hello there");
  });

  it("renders no end marker once the line ends and all of it shows", () => {
    s.beginSpeech();
    s.pushSpeech("Hi");
    vi.advanceTimersByTime(1000);
    s.endSpeech();

    expect(mount.querySelector(".yui-bubble__next")).toBeNull();
  });

  it("types nothing more once the bubble hides, whatever the voice still reports", () => {
    s.beginSpeech();
    s.pushSpeech("One. Two.");
    s.endSpeech({ defer: true });
    vi.advanceTimersByTime(100);
    mount.querySelector<HTMLElement>(".yui-bubble__close")!.click();
    const shown = text();

    s.finishSpeech();
    s.endSpeech();
    vi.advanceTimersByTime(300);

    expect(text()).toBe(shown);
    expect(mount.querySelector(".yui-bubble")!.classList.contains("is-typing")).toBe(false);
  });

  it("types the rendered line, never its markdown syntax or a partial link", () => {
    const raw = "Here is **bold** and [label](https://example.com/x) now.";
    const seen: string[] = [];
    const look = () => {
      const el = mount.querySelector(".yui-bubble__text")!;
      seen.push(el.textContent ?? "");
      for (const a of el.querySelectorAll("a")) {
        expect(a.getAttribute("href")).toBe("https://example.com/x");
      }
    };
    s.beginSpeech();
    for (let i = 0; i < raw.length; i += 3) {
      s.pushSpeech(raw.slice(i, i + 3));
      vi.advanceTimersByTime(30);
      look();
    }
    s.endSpeech();
    for (let i = 0; i < 100; i++) {
      vi.advanceTimersByTime(20);
      look();
    }

    expect(seen.at(-1)).toBe("Here is bold and label now.");
    expect(seen.filter((t) => /[*[]|\]\(|http/.test(t))).toEqual([]);
  });

  it("marks an image that fails to load as broken while the line still types", () => {
    s.beginSpeech();
    s.pushSpeech("![Cat](https://example.com/cat.png) and a few more words");
    vi.advanceTimersByTime(200);
    const img = mount.querySelector<HTMLImageElement>(".yui-bubble__text img")!;
    img.dispatchEvent(new Event("error"));
    expect(img.classList.contains("is-broken")).toBe(true);
  });

  it.each([
    ["it types out", "typed"],
    ["a click completes it", "click"],
  ] as const)("reports all of a line shown once %s", (_how, how) => {
    const onAllShown = vi.fn();
    const box = createSurfaces({ tool: noTool, mount, onAllShown });
    box.beginSpeech();
    box.pushSpeech("Hello there");
    box.endSpeech({ defer: true });
    expect(onAllShown).not.toHaveBeenCalled();

    if (how === "click") box.el.querySelector<HTMLElement>(".yui-bubble__box")!.click();
    else vi.advanceTimersByTime(1000);

    expect(onAllShown).toHaveBeenCalled();
    box.dispose();
  });

  it("shows the whole line at once under reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
    }));
    s.beginSpeech();
    s.pushSpeech("Hello there");
    expect(text()).toBe("Hello there");
  });
});

describe("backlog — holds the bubble while open", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  const DWELL = 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      backlog: { read: () => [{ who: "You", text: "Hi" }] },
    });
    s.beginSpeech();
    s.pushSpeech("Hello!");
    s.endSpeech();
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const bubble = () => mount.querySelector<HTMLElement>(".yui-bubble")!;
  const toggle = () => mount.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!;
  const panel = () => mount.querySelector<HTMLElement>(".yui-bubble__backlog")!;

  it("takes no dwell while the backlog is open, and its dwell again once closed", () => {
    toggle().click();
    vi.advanceTimersByTime(DWELL * 3);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    toggle().click();
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("closes the backlog when the bubble hides", () => {
    toggle().click();
    s.hideSpeech();
    expect(panel().hidden).toBe(true);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("backlog — receded Backlog pill in compact (character-window) variant", () => {
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  const DWELL = 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      compact: true,
      backlog: { read: () => [{ who: "You", text: "Hi" }] },
    });
    s.beginSpeech();
    s.pushSpeech("Hello!");
    s.endSpeech();
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const bubble = () => mount.querySelector<HTMLElement>(".yui-bubble")!;
  const toggle = () => mount.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!;
  const panel = () => mount.querySelector<HTMLElement>(".yui-bubble__backlog")!;

  const hitTargets = () =>
    INTERACTIVE_OVERLAY_SELECTORS.flatMap((sel) => [...mount.querySelectorAll(sel)]).filter((el) =>
      el.closest(".yui-bubble"),
    );

  it("keeps the Backlog pill visible and targetable alone after recede, while dismiss hides it outright", () => {
    vi.advanceTimersByTime(DWELL + 900);

    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      toggleHidden: toggle().hidden,
      targets: hitTargets().map((el) => el.className),
    }).toEqual({
      hidden: false,
      visible: false,
      receded: true,
      toggleHidden: false,
      targets: ["yui-floating-chip yui-bubble__backlog-toggle"],
    });

    // A dismiss leaves no pill behind.
    s.beginSpeech();
    s.pushSpeech("Bye.");
    s.endSpeech();
    mount.querySelector<HTMLButtonElement>(".yui-bubble__close")!.click();
    vi.advanceTimersByTime(400);
    expect({
      hidden: bubble().hidden,
      receded: bubble().classList.contains("is-receded"),
      targets: hitTargets(),
    }).toEqual({ hidden: true, receded: false, targets: [] });
  });

  it("is on the screen with a line, a restored reply or the open Backlog, and not as the pill alone", () => {
    const reports: [shown: boolean, onScreen: boolean][] = [];
    s.onShown((shown) => reports.push([shown, s.isOnScreen()]));
    expect(s.isOnScreen()).toBe(true);

    vi.advanceTimersByTime(DWELL + 900);
    expect(s.isOnScreen()).toBe(false);

    toggle().click();
    expect(s.isOnScreen()).toBe(true);
    toggle().click();
    expect(s.isOnScreen()).toBe(false);

    bubble().dispatchEvent(new Event("pointerenter"));
    expect(s.isOnScreen()).toBe(true);
    bubble().dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(DWELL + 900);
    expect(s.isOnScreen()).toBe(false);

    s.hideSpeech();
    expect(s.isOnScreen()).toBe(false);
    expect(reports).toEqual([
      [false, true],
      [false, true],
      [false, false],
    ]);
  });

  it.each([
    ["caught while it recedes", DWELL + 100],
    ["restored from the pill", DWELL + 900],
  ])("a reply %s takes speech actions, and holds with them", (_name, ms) => {
    vi.advanceTimersByTime(ms);
    bubble().dispatchEvent(new Event("pointerenter"));

    s.showSpeechActions([{ label: "Reconnect", onClick: () => {} }]);
    bubble().dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(DWELL + 900);

    expect([
      mount.querySelector(".yui-bubble__speech-action button")?.textContent,
      bubble().classList.contains("is-visible"),
    ]).toEqual(["Reconnect", true]);
  });

  it.each([
    "pointer",
    "focus",
  ] as const)("%s on the receded Backlog pill restores the recent reply and leaving re-arms recede", (how) => {
    vi.advanceTimersByTime(DWELL + 900);
    expect(bubble().classList.contains("is-receded")).toBe(true);

    if (how === "pointer") {
      bubble().dispatchEvent(new Event("pointerenter"));
    } else {
      toggle().dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      restored: bubble().classList.contains("is-restored"),
      text: mount.querySelector(".yui-bubble__text")?.textContent,
    }).toEqual({ visible: true, receded: false, restored: true, text: "Hello!" });

    if (how === "pointer") {
      bubble().dispatchEvent(new Event("pointerleave"));
    } else {
      toggle().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    }
    vi.advanceTimersByTime(DWELL + 900);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: false, receded: true });
  });

  it("opens and closes the backlog panel from the receded pill, returning to pill-only state, and resets on beginSpeech", () => {
    vi.advanceTimersByTime(DWELL + 900);
    expect(bubble().classList.contains("is-receded")).toBe(true);

    // Direct click while receded: panel opens with only pill + panel hit-testable.
    toggle().click();
    expect({
      panelHidden: panel().hidden,
      receded: bubble().classList.contains("is-receded"),
      targets: hitTargets().map((el) => el.className),
    }).toEqual({
      panelHidden: false,
      receded: true,
      targets: ["yui-floating-chip yui-bubble__backlog-toggle", "yui-bubble__backlog"],
    });

    // Closing returns to pill-only state.
    toggle().click();
    expect({
      panelHidden: panel().hidden,
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ panelHidden: true, visible: false, receded: true });

    // Restoring via hover, then opening and closing the panel, also returns to pill-only state.
    bubble().dispatchEvent(new Event("pointerenter"));
    toggle().click();
    expect(panel().hidden).toBe(false);
    toggle().click();
    expect({
      panelHidden: panel().hidden,
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ panelHidden: true, visible: false, receded: true });

    // Next beginSpeech resets to the normal bubble and closes any open panel.
    toggle().click();
    expect(panel().hidden).toBe(false);
    s.beginSpeech();
    s.pushSpeech("Fresh line.");
    s.endSpeech();
    expect({
      panelHidden: panel().hidden,
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      text: mount.querySelector(".yui-bubble__text")?.textContent,
    }).toEqual({ panelHidden: true, visible: true, receded: false, text: "Fresh line." });
  });

  it("ignores a late or repeated endSpeech once the bubble has receded", () => {
    vi.advanceTimersByTime(DWELL + 900);
    expect(bubble().classList.contains("is-receded")).toBe(true);

    s.endSpeech();
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      receding: bubble().classList.contains("is-receding"),
    }).toEqual({ visible: false, receded: true, receding: false });

    // Dwell must not re-arm and kick off a fresh recede.
    vi.advanceTimersByTime(DWELL + 900);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      receding: bubble().classList.contains("is-receding"),
    }).toEqual({ visible: false, receded: true, receding: false });
  });
});

describe("recede — system-timed exit and mid-fade recovery", () => {
  const DWELL = 5000;
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({ tool: noTool, mount, dwellMs: DWELL, compact: true });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const bubble = () => mount.querySelector<HTMLElement>(".yui-bubble")!;
  const tools = () => mount.querySelector<HTMLElement>(".yui-bubble__tools")!;
  const closeBtn = () => mount.querySelector<HTMLButtonElement>(".yui-bubble__close")!;

  function dispatchOpacityEnd(target: HTMLElement, bubbles = false): void {
    const e = new Event("transitionend", { bubbles }) as TransitionEvent & {
      propertyName: string;
    };
    Object.defineProperty(e, "propertyName", { value: "opacity", configurable: true });
    target.dispatchEvent(e);
  }

  it("enters is-receding after dwell while keeping hit-testing live, ignores descendant transitionend, and hides once recede finishes", () => {
    s.beginSpeech();
    s.pushSpeech("Short.");
    s.endSpeech();

    vi.advanceTimersByTime(DWELL);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      hidden: bubble().hidden,
    }).toEqual({ visible: true, receding: true, hidden: false });

    // A bubbling opacity transitionend from a child (e.g. edge tools) must not cut the 700ms recede short.
    dispatchOpacityEnd(tools(), true);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      hidden: bubble().hidden,
    }).toEqual({ visible: true, receding: true, hidden: false });

    vi.advanceTimersByTime(900);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      hidden: bubble().hidden,
    }).toEqual({ visible: false, receding: false, hidden: true });
  });

  it.each([
    "pointer",
    "focus",
  ] as const)("%s entering mid-recede cancels the recede and leaving re-arms the dwell", (how) => {
    s.beginSpeech();
    s.pushSpeech("Catch me.");
    s.endSpeech();

    vi.advanceTimersByTime(DWELL + 300);
    expect(bubble().classList.contains("is-receding")).toBe(true);

    if (how === "pointer") {
      bubble().dispatchEvent(new Event("pointerenter"));
    } else {
      closeBtn().dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      restored: bubble().classList.contains("is-restored"),
    }).toEqual({ visible: true, receding: false, restored: true });

    vi.advanceTimersByTime(DWELL * 2);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      hidden: bubble().hidden,
    }).toEqual({ visible: true, receding: false, hidden: false });

    if (how === "pointer") {
      bubble().dispatchEvent(new Event("pointerleave"));
    } else {
      closeBtn().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    }
    vi.advanceTimersByTime(DWELL - 1);
    expect(bubble().classList.contains("is-receding")).toBe(false);

    vi.advanceTimersByTime(1);
    expect(bubble().classList.contains("is-receding")).toBe(true);

    dispatchOpacityEnd(bubble());
    expect({
      visible: bubble().classList.contains("is-visible"),
      hidden: bubble().hidden,
    }).toEqual({ visible: false, hidden: true });
  });

  it("dismiss hides immediately with is-dismissing instead of receding", () => {
    s.beginSpeech();
    s.pushSpeech("Close now.");
    s.endSpeech();

    closeBtn().click();
    expect({
      visible: bubble().classList.contains("is-visible"),
      receding: bubble().classList.contains("is-receding"),
      dismissing: bubble().classList.contains("is-dismissing"),
    }).toEqual({ visible: false, receding: false, dismissing: true });

    vi.advanceTimersByTime(400);
    expect({
      hidden: bubble().hidden,
      dismissing: bubble().classList.contains("is-dismissing"),
    }).toEqual({ hidden: true, dismissing: false });
  });

  it("holds an unvoiced 150-char line for 10s (chars / 15) and a voiced 150-char line for 5s", () => {
    const line150 = "a".repeat(150);

    // Unvoiced: holds max(5s, 150/15 s) = 10s after finishSpeech({ played: false, failed: false }).
    s.beginSpeech();
    s.pushSpeech(line150);
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: false, failed: false });

    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-receding")).toBe(false);
    vi.advanceTimersByTime(4999);
    expect(bubble().classList.contains("is-receding")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(bubble().classList.contains("is-receding")).toBe(true);

    // Voiced: holds dwell (5s) regardless of length.
    s.beginSpeech();
    s.pushSpeech(line150);
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: true, failed: false });

    vi.advanceTimersByTime(DWELL - 1);
    expect(bubble().classList.contains("is-receding")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(bubble().classList.contains("is-receding")).toBe(true);
  });

  it("measures rendered text length, not markdown syntax or URLs, for unvoiced reading time", () => {
    // Bold 150-char rendered text holds 10s; a short link with a 150-char URL holds only 5s.
    s.beginSpeech();
    s.pushSpeech(`**${"b".repeat(150)}**`);
    s.endSpeech();
    vi.advanceTimersByTime(9999);
    expect(bubble().classList.contains("is-receding")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(bubble().classList.contains("is-receding")).toBe(true);

    s.beginSpeech();
    s.pushSpeech(`See [here](https://example.com/${"x".repeat(150)}).`);
    s.endSpeech();
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-receding")).toBe(true);
  });

  it("hides a message-window bubble directly at dwell without recede, dismiss class, hover-catch, or receded pill", () => {
    const msgMount = document.createElement("div");
    document.body.appendChild(msgMount);
    const msg = createSurfaces({
      tool: noTool,
      mount: msgMount,
      dwellMs: DWELL,
      backlog: { read: () => [{ who: "You", text: "Earlier" }] },
    });
    msg.el.classList.add("yui-ui--message");
    const msgBubble = msgMount.querySelector<HTMLElement>(".yui-bubble")!;

    msg.beginSpeech();
    msg.pushSpeech("Message window reply.");
    msg.endSpeech();

    vi.advanceTimersByTime(DWELL);
    expect({
      visible: msgBubble.classList.contains("is-visible"),
      receding: msgBubble.classList.contains("is-receding"),
      dismissing: msgBubble.classList.contains("is-dismissing"),
    }).toEqual({ visible: false, receding: false, dismissing: false });

    // Hovering mid-fade does not catch a message-window hide, and settling leaves no Backlog pill.
    msgBubble.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(400);
    expect({
      hidden: msgBubble.hidden,
      receded: msgBubble.classList.contains("is-receded"),
      restored: msgBubble.classList.contains("is-restored"),
    }).toEqual({ hidden: true, receded: false, restored: false });

    msg.dispose();
    msgMount.remove();
  });
});

describe("Voice only mode (character window)", () => {
  const DWELL = 5000;
  const REPLY = { turn_id: "t1", event_name: "user.text_submitted" };
  const GREETING = { turn_id: "greeting:1", event_name: "greeting" };
  let mount: HTMLElement;
  let mode: BubbleDisplay;
  let voiceOk: boolean;
  let backlogLines: Array<{ who: string; text: string }>;
  let listeners: Set<() => void>;
  let s: ReturnType<typeof createSurfaces>;

  function setMode(next: BubbleDisplay): void {
    mode = next;
    for (const cb of [...listeners]) cb();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    mode = "voice_only";
    voiceOk = true;
    backlogLines = [{ who: "You", text: "Earlier" }];
    listeners = new Set();
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      compact: true,
      bubbleDisplay: () => mode,
      subscribeBubbleDisplay: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      voiceAvailable: () => voiceOk,
      backlog: { read: () => backlogLines },
    });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const bubble = () => mount.querySelector<HTMLElement>(".yui-bubble")!;
  const text = () => mount.querySelector<HTMLElement>(".yui-bubble__text")!.textContent ?? "";
  const sr = () => mount.querySelector<HTMLElement>(".yui-bubble__sr")!.textContent ?? "";
  const toggle = () => mount.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!;

  it("hides a reply and its user quote while speaking, keeps the Backlog pill targetable, and restores on pill hover", () => {
    s.quoteUser({ text: "How are you?", images: 0, via: "text" });
    expect(bubble().classList.contains("is-visible")).toBe(false);
    expect(bubble().classList.contains("is-receded")).toBe(true);
    expect(toggle().hidden).toBe(false);

    s.beginSpeech(REPLY);
    s.pushSpeech("Doing ");
    s.pushSpeech("great!");
    s.endSpeech({ defer: true });
    s.settleQuote();
    s.finishSpeech({ played: true, failed: false });

    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
      toggleHidden: toggle().hidden,
      text: text(),
      sr: sr(),
    }).toEqual({
      visible: false,
      receded: true,
      toggleHidden: false,
      text: "Doing great!",
      sr: "Doing great!",
    });

    bubble().dispatchEvent(new Event("pointerenter"));
    expect({
      visible: bubble().classList.contains("is-visible"),
      restored: bubble().classList.contains("is-restored"),
      text: text(),
    }).toEqual({ visible: true, restored: true, text: "Doing great!" });

    bubble().dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-receding")).toBe(true);
    vi.advanceTimersByTime(900);
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: false, receded: true });
  });

  it.each([
    ["unvoiced", { played: false, failed: false }],
    ["failed", { played: true, failed: true }],
  ] as const)("reveals a Voice only reply at finishSpeech when %s", (_kind, outcome) => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Fallback line.");
    s.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.finishSpeech(outcome);
    vi.advanceTimersByTime(20);
    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
      text: text(),
    }).toEqual({ hidden: false, visible: true, text: "Fallback line." });

    vi.advanceTimersByTime(DWELL);
    expect(bubble().classList.contains("is-receding")).toBe(true);
  });

  it("reveals in Voice only when no voice is available", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Hidden while voice works.");
    s.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);

    voiceOk = false;
    s.beginSpeech(REPLY);
    s.pushSpeech("No voice here.");
    s.endSpeech();
    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
    }).toEqual({ hidden: false, visible: true });
  });

  it("reveals in Voice only when showSpeechActions runs", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Check this.");
    s.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.showSpeechActions([{ label: "Reconnect", onClick: () => {} }]);
    vi.advanceTimersByTime(20);
    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
      held: bubble().classList.contains("is-held"),
    }).toEqual({ hidden: false, visible: true, held: true });
  });

  it("reveals in Voice only when the reply renders a link", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Checking… ");
    vi.advanceTimersByTime(50);
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.pushSpeech("See [the guide](https://example.com).");
    vi.advanceTimersByTime(50);
    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
    }).toEqual({ hidden: false, visible: true });
  });

  it("reveals in Voice only when the reply holds a fenced code block", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Checking… ");
    vi.advanceTimersByTime(50);
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.pushSpeech("\n```\nconst x = 1;\n```");
    vi.advanceTimersByTime(50);
    expect({
      hidden: bubble().hidden,
      visible: bubble().classList.contains("is-visible"),
    }).toEqual({ hidden: false, visible: true });
  });

  it("shows a written reply in Voice only to its end, and hides the spoken one after it", () => {
    s.beginSpeech(REPLY, { written: true });
    s.pushSpeech("Written ");
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);
    // The display mode is chosen again mid-line; a line with no voice stays readable.
    setMode("voice_only");
    s.pushSpeech("reply.");
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.beginSpeech(REPLY);
    s.pushSpeech("Spoken reply.");
    expect(bubble().classList.contains("is-visible")).toBe(false);
  });

  it("always shows asides, greetings and app notices in Voice only", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Hidden reply.");
    s.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);

    s.beginSpeech(undefined, { aside: true });
    s.pushSpeech("Thinking…");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.beginSpeech(GREETING);
    s.pushSpeech("Welcome back!");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);

    s.beginSpeech();
    s.pushSpeech("Hotkey failed.");
    s.endSpeech();
    expect(bubble().classList.contains("is-visible")).toBe(true);
  });

  it("hides mid-line when switching into Voice only and shows text so far when switching out", () => {
    setMode("recede");
    s.beginSpeech(REPLY);
    s.pushSpeech("First half");
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    setMode("voice_only");
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: false, receded: true });

    s.pushSpeech(" and second.");
    setMode("recede");
    vi.advanceTimersByTime(20);
    expect({
      visible: bubble().classList.contains("is-visible"),
      text: text(),
    }).toEqual({ visible: true, text: "First half and second." });
  });

  it("does not hide a settled dwelling line when switching into Voice only", () => {
    setMode("recede");
    s.beginSpeech(REPLY);
    s.pushSpeech("Settled reply.");
    s.endSpeech();
    vi.advanceTimersByTime(DWELL / 2);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    setMode("voice_only");
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: true, receded: false });

    vi.advanceTimersByTime(DWELL / 2);
    expect(bubble().classList.contains("is-receding")).toBe(true);
  });

  it("keeps a reply holding a code block shown when switching into Voice only", () => {
    setMode("recede");
    s.beginSpeech(REPLY);
    s.pushSpeech("```\nconst x = 1;\n```");
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    setMode("voice_only");
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: true, receded: false });
  });

  it("does not hide a line already revealed by Voice only fallback on mode switch, and resets that guard on the next line", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Unvoiced fallback.");
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: false, failed: false });
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);

    // Switching out and back to Voice only must not hide an already-revealed fallback line.
    setMode("recede");
    setMode("voice_only");
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: true, receded: false });

    // The next line resets the reveal guard: a voiced line stays hidden and mid-line switch hides it.
    s.beginSpeech(REPLY);
    s.pushSpeech("Next voiced line.");
    s.endSpeech({ defer: true });
    s.finishSpeech({ played: true, failed: false });
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: false, receded: true });

    setMode("recede");
    s.beginSpeech(REPLY);
    s.pushSpeech("Mid-line switch after reset.");
    vi.advanceTimersByTime(20);
    setMode("voice_only");
    expect({
      visible: bubble().classList.contains("is-visible"),
      receded: bubble().classList.contains("is-receded"),
    }).toEqual({ visible: false, receded: true });
  });

  it("treats voice_only as recede in a non-compact bubble while hiding it in compact", () => {
    s.beginSpeech(REPLY);
    s.pushSpeech("Hidden in character window.");
    s.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);

    const msgMount = document.createElement("div");
    document.body.appendChild(msgMount);
    const msg = createSurfaces({
      tool: noTool,
      mount: msgMount,
      dwellMs: DWELL,
      bubbleDisplay: () => "voice_only",
      voiceAvailable: () => true,
    });
    const msgBubble = msgMount.querySelector<HTMLElement>(".yui-bubble")!;

    msg.beginSpeech(REPLY);
    msg.pushSpeech("Always shown in message window.");
    msg.endSpeech();
    expect(msgBubble.classList.contains("is-visible")).toBe(true);

    vi.advanceTimersByTime(DWELL);
    expect(msgBubble.classList.contains("is-visible")).toBe(false);

    msg.dispose();
    msgMount.remove();
  });
});

describe("speechPlayback and numbered sentences", () => {
  const DWELL = 5000;
  let root: HTMLElement;
  let bubbleEl: HTMLElement;
  let bubbleSr: HTMLElement;

  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    root = document.createElement("div");
    root.className = "yui-ui";
    bubbleEl = document.createElement("div");
    bubbleEl.className = "yui-bubble";
    bubbleEl.hidden = true;
    bubbleSr = document.createElement("span");
    bubbleSr.className = "yui-bubble__sr";
    root.append(bubbleEl, bubbleSr);
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
    vi.useRealTimers();
  });

  it("accepts numbered pushSpeech and speechPlayback, waiting for endSpeech and typing before onAllShown", () => {
    const onAllShown = vi.fn();
    const bubble = createSpeechBubble({ root, bubbleEl, bubbleSr }, { dwellMs: DWELL, onAllShown });

    bubble.beginSpeech();
    bubble.pushSpeech("First sentence.", undefined, 0);
    vi.advanceTimersByTime(1000);
    expect(onAllShown).not.toHaveBeenCalled();

    bubble.speechPlayback({ sentence: 0, type: "start", durationMs: 1200 });
    bubble.speechPlayback({ sentence: 0, type: "end" });
    bubble.pushSpeech(" Second sentence.", undefined, 1);
    bubble.endSpeech({ defer: true });
    expect(onAllShown).not.toHaveBeenCalled();
    expect(bubbleSr.textContent).toBe("First sentence. Second sentence.");

    vi.advanceTimersByTime(2000);
    expect(onAllShown).toHaveBeenCalledTimes(1);
    expect(bubble.text.textContent).toBe("First sentence. Second sentence.");

    // Deferred line still holds past dwell until finishSpeech.
    vi.advanceTimersByTime(DWELL * 2);
    expect(bubbleEl.classList.contains("is-visible")).toBe(true);

    bubble.speechPlayback({ sentence: 1, type: "start", durationMs: 800 });
    bubble.speechPlayback({ sentence: 1, type: "end" });
    bubble.finishSpeech({ played: true, failed: false });
    vi.advanceTimersByTime(DWELL);
    expect(bubbleEl.classList.contains("is-visible")).toBe(false);

    bubble.dispose();
  });
});

describe("bubble look — the bubble wears the look it is given", () => {
  const REPLY = { turn_id: "t1", event_name: "user.text_submitted" };
  const NEXT = { turn_id: "t2", event_name: "user.text_submitted" };
  type BubbleOptions = NonNullable<Parameters<typeof createSpeechBubble>[1]>;
  let root: HTMLElement;
  let bubbleEl: HTMLElement;
  let bubbleSr: HTMLElement;
  let bubble: ReturnType<typeof createSpeechBubble>;

  function mountBubble(options: BubbleOptions = {}): void {
    root = document.createElement("div");
    root.className = "yui-ui";
    bubbleEl = document.createElement("div");
    bubbleEl.className = "yui-bubble";
    bubbleEl.hidden = true;
    bubbleSr = document.createElement("span");
    bubbleSr.className = "yui-bubble__sr";
    root.append(bubbleEl, bubbleSr);
    document.body.appendChild(root);
    bubble = createSpeechBubble({ root, bubbleEl, bubbleSr }, { dwellMs: 5000, ...options });
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    bubble.dispose();
    root.remove();
    vi.useRealTimers();
  });

  it("wears the cloud look when no look is given", () => {
    mountBubble();

    expect(bubbleEl.dataset.look).toBe("cloud");
  });

  it("keeps the look a line began with, and reads look() again for the next line", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    expect(bubbleEl.dataset.look).toBe("paper");

    look = "cloud";
    bubble.pushSpeech(" More.");
    bubble.endSpeech();
    expect(bubbleEl.dataset.look).toBe("paper");

    bubble.beginSpeech(NEXT);
    expect(bubbleEl.dataset.look).toBe("cloud");
  });

  it("reads look() when the user's quote opens an empty bubble", () => {
    let look: BubbleLook = "cloud";
    mountBubble({ look: () => look });

    look = "paper";
    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    expect(bubbleEl.dataset.look).toBe("paper");
  });

  it("restores a parked line in the look it had", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Interrupted line.");

    look = "cloud";
    bubble.beginSpeech(undefined, { aside: true, parks: "new" });
    bubble.pushSpeech("One moment.");
    expect(bubbleEl.dataset.look).toBe("cloud");

    bubble.restoreSpeech();
    expect(bubbleEl.dataset.look).toBe("paper");
  });

  it("writes the current look when an app notice replaces a hidden paper line", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    expect(bubbleEl.dataset.look).toBe("paper");

    bubble.hideSpeech();
    look = "cloud";
    bubble.beginSpeech(undefined);
    bubble.pushSpeech("Notice.");

    expect(bubbleEl.dataset.look).toBe("cloud");
  });

  it("keeps a paper line's look when a held user quote reveals over it, then reads look() for her next line", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    bubble.holdForTurn(true);
    look = "cloud";
    bubble.reveal({ clearSpeech: true });
    expect(bubbleEl.dataset.look).toBe("paper");

    bubble.beginSpeech(NEXT);
    expect(bubbleEl.dataset.look).toBe("cloud");
  });
});

describe("onLineChange — the line that occupies the bubble", () => {
  const DWELL = 5000;
  const RECEDE = 900;
  const REPLY = { turn_id: "t1", event_name: "user.text_submitted" };
  const NEXT = { turn_id: "t2", event_name: "user.text_submitted" };
  type LineEvent = { look: BubbleLook } | null;
  type BubbleOptions = NonNullable<Parameters<typeof createSpeechBubble>[1]>;
  let root: HTMLElement;
  let bubbleEl: HTMLElement;
  let bubbleSr: HTMLElement;
  let bubble: ReturnType<typeof createSpeechBubble>;
  let seen: LineEvent[];
  let off: () => void;

  function mountBubble(options: BubbleOptions = {}): void {
    root = document.createElement("div");
    root.className = "yui-ui";
    bubbleEl = document.createElement("div");
    bubbleEl.className = "yui-bubble";
    bubbleEl.hidden = true;
    bubbleSr = document.createElement("span");
    bubbleSr.className = "yui-bubble__sr";
    root.append(bubbleEl, bubbleSr);
    document.body.appendChild(root);
    seen = [];
    bubble = createSpeechBubble(
      { root, bubbleEl, bubbleSr },
      { dwellMs: DWELL, compact: true, ...options },
    );
    off = bubble.onLineChange((line) => seen.push(line));
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    bubble.dispose();
    root.remove();
    vi.useRealTimers();
  });

  it("reports her line when it begins and nothing for an app notice", () => {
    mountBubble();
    bubble.beginSpeech(undefined);
    bubble.pushSpeech("Notice.");
    expect(seen).toEqual([]);

    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    expect(seen).toEqual([{ look: "cloud" }]);
  });

  it("reports null when an app notice replaces her line", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    bubble.beginSpeech(undefined);
    bubble.pushSpeech("Notice.");

    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("keeps the line while it recedes and reports null once the recede finishes", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her reply.");
    bubble.endSpeech();

    vi.advanceTimersByTime(DWELL);
    expect(bubbleEl.classList.contains("is-receding")).toBe(true);
    expect(seen).toEqual([{ look: "cloud" }]);

    vi.advanceTimersByTime(RECEDE);
    expect(bubbleEl.hidden).toBe(true);
    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("keeps the line when the pointer catches it mid-recede", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Catch me.");
    bubble.endSpeech();
    vi.advanceTimersByTime(DWELL);
    expect(bubbleEl.classList.contains("is-receding")).toBe(true);

    bubbleEl.dispatchEvent(new Event("pointerenter"));

    expect(seen).toEqual([{ look: "cloud" }]);
  });

  it("keeps the line while the Backlog opens on a receding bubble, and closing returns it to the dwell", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Hold on.");
    bubble.endSpeech();
    vi.advanceTimersByTime(DWELL);
    expect(bubbleEl.classList.contains("is-receding")).toBe(true);

    bubble.keepOpen(true);
    expect(bubbleEl.classList.contains("is-receding")).toBe(false);
    expect(bubbleEl.classList.contains("is-restored")).toBe(true);
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.keepOpen(false);
    vi.advanceTimersByTime(DWELL + RECEDE);
    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("keeps the line under Keep until dismissed until the bubble is closed", () => {
    mountBubble({ display: () => "keep" });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Stay put.");
    bubble.endSpeech();
    vi.advanceTimersByTime(DWELL * 2);
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.hideSpeech();
    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("keeps the line through the user's quote, and reports a new look on her next line in another look", () => {
    let look: BubbleLook = "cloud";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("First reply.");
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.beginSpeech(NEXT);
    bubble.pushSpeech("Same look.");
    expect(seen).toEqual([{ look: "cloud" }]);

    look = "paper";
    bubble.beginSpeech({ turn_id: "t3", event_name: "user.text_submitted" });
    bubble.pushSpeech("Paper reply.");
    expect(seen).toEqual([{ look: "cloud" }, { look: "paper" }]);
  });

  it("reports null when a held turn ends with no line of hers", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.holdForTurn(false);
    expect(seen).toEqual([{ look: "cloud" }, null]);

    bubble.release(true);
    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("reports null and reads look() again when a reveal clears her receding line without a held turn", () => {
    let look: BubbleLook = "cloud";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Receding.");
    bubble.endSpeech();
    vi.advanceTimersByTime(DWELL);
    expect(bubbleEl.classList.contains("is-receding")).toBe(true);

    look = "paper";
    bubble.reveal();

    expect(seen).toEqual([{ look: "cloud" }, null]);
    expect(bubbleEl.dataset.look).toBe("paper");
  });

  it("reports nothing while Voice only hides her line until unplayed playback reveals it", () => {
    mountBubble({ display: () => "voice_only", voiceAvailable: () => true });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Hidden reply.");
    bubble.endSpeech({ defer: true });
    expect(seen).toEqual([]);

    bubble.finishSpeech({ played: false, failed: false });
    expect(seen).toEqual([{ look: "cloud" }]);
  });

  it("reports null when switching into Voice only mid-line", () => {
    let mode: BubbleDisplay = "recede";
    const listeners = new Set<() => void>();
    mountBubble({
      display: () => mode,
      subscribeDisplay: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      voiceAvailable: () => true,
    });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    expect(seen).toEqual([{ look: "cloud" }]);

    mode = "voice_only";
    for (const cb of [...listeners]) cb();

    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("reports null when a new line begins hidden by Voice only while her line occupies the bubble", () => {
    let mode: BubbleDisplay = "recede";
    mountBubble({ display: () => mode, voiceAvailable: () => true });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("First line.");
    expect(seen).toEqual([{ look: "cloud" }]);

    mode = "voice_only";
    bubble.beginSpeech(NEXT);
    bubble.pushSpeech("Hidden next line.");

    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("reports a parked line restored in its look", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Interrupted line.");
    expect(seen).toEqual([{ look: "paper" }]);

    look = "cloud";
    bubble.beginSpeech(undefined, { aside: true, parks: "new" });
    bubble.pushSpeech("One moment.");
    expect(seen).toEqual([{ look: "paper" }, { look: "cloud" }]);

    bubble.restoreSpeech();
    expect(seen).toEqual([{ look: "paper" }, { look: "cloud" }, { look: "paper" }]);
  });

  it("sends nothing when a receded line is restored from the pill, and keeps its look", () => {
    let look: BubbleLook = "paper";
    mountBubble({ look: () => look });
    bubble.setHasBacklog(() => true);
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Restore me.");
    bubble.endSpeech();
    vi.advanceTimersByTime(DWELL + RECEDE);
    look = "cloud";
    expect(bubbleEl.classList.contains("is-receded")).toBe(true);
    expect(seen).toEqual([{ look: "paper" }, null]);

    bubbleEl.dispatchEvent(new Event("pointerenter"));

    expect(bubbleEl.classList.contains("is-visible")).toBe(true);
    expect(bubbleEl.dataset.look).toBe("paper");
    expect(seen).toEqual([{ look: "paper" }, null]);
  });

  it("ends her line when a hidden Voice only line releases with no text to show and the pill stays", () => {
    let mode: BubbleDisplay = "voice_only";
    mountBubble({ display: () => mode, voiceAvailable: () => true });
    bubble.setHasBacklog(() => true);
    bubble.beginSpeech(REPLY);
    bubble.endSpeech();
    bubble.release(false);

    mode = "recede";
    bubble.reveal();

    expect(seen).toEqual([]);
  });

  it("does not report her cleared line's look when a hidden held quote is revealed before her next line", () => {
    let mode: BubbleDisplay = "voice_only";
    const listeners = new Set<() => void>();
    mountBubble({
      display: () => mode,
      subscribeDisplay: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      voiceAvailable: () => true,
    });
    bubble.beginSpeech(undefined, { aside: true });
    bubble.pushSpeech("One moment.");
    expect(seen).toEqual([{ look: "cloud" }]);

    bubble.holdForTurn(true);
    bubble.reveal({ clearSpeech: true });
    expect(seen).toEqual([{ look: "cloud" }, null]);

    mode = "recede";
    for (const cb of [...listeners]) cb();

    expect(seen).toEqual([{ look: "cloud" }, null]);
  });

  it("sends nothing after unsubscribe", () => {
    mountBubble();
    bubble.beginSpeech(REPLY);
    bubble.pushSpeech("Her line.");
    expect(seen).toEqual([{ look: "cloud" }]);

    off();
    bubble.hideSpeech();

    expect(seen).toEqual([{ look: "cloud" }]);
  });
});

describe("a finished line fades by itself", () => {
  const DWELL = 5000;
  let mount: HTMLElement;
  let s: ReturnType<typeof createSurfaces>;
  let sendReasoning: (state: { text: string; live: boolean }) => void;

  beforeEach(() => {
    vi.useFakeTimers();
    mount = document.createElement("div");
    document.body.appendChild(mount);
    s = createSurfaces({
      tool: noTool,
      mount,
      dwellMs: DWELL,
      reasoning: {
        get: () => ({ text: "", live: false }),
        subscribe: (cb) => {
          sendReasoning = cb;
          return () => {};
        },
      },
    });
  });

  afterEach(() => {
    s.dispose();
    mount.remove();
    vi.useRealTimers();
  });

  const isVisible = (): boolean =>
    mount.querySelector(".yui-bubble")!.classList.contains("is-visible");

  it("fades the next line after the bubble was closed while a turn was running", () => {
    s.quoteUser({ text: "How are you?", images: 0, via: "text" });
    s.hideSpeech();
    s.beginSpeech();
    s.pushSpeech("Her line.");
    s.endSpeech();
    expect(isVisible()).toBe(true);

    vi.advanceTimersByTime(DWELL);

    expect(isVisible()).toBe(false);
  });

  it("fades a line that began while her reasoning was still arriving", () => {
    sendReasoning({ text: "Weighing it.", live: true });
    s.beginSpeech();
    s.pushSpeech("Her line.");
    s.endSpeech();
    expect(isVisible()).toBe(true);

    vi.advanceTimersByTime(DWELL);

    expect(isVisible()).toBe(false);
  });
});
