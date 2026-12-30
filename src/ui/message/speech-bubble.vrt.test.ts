import { beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../styles.css";
import "./message-window.css";
import { createSurfaces } from "../surfaces/surfaces";
import { noTool } from "../surfaces/test-helpers";
import { createQuoteSlot } from "./quote-slot";
import { createSpeechBubble } from "./speech-bubble";
import { createUserQuote } from "./user-quote";

beforeEach(() => {
  document.body.innerHTML =
    '<div id="app"><div class="yui-root"><div class="yui-stage"></div></div></div>';
});

it.each(["dawn", "hearth"] as const)("paints the speech bubble in %s", async (theme) => {
  let allShown!: () => void;
  const shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    onAllShown: allShown,
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("I kept the **kettle** warm.\n\n");
  surfaces.pushSpeech("- the report is ready\n- the rain stops by evening");
  surfaces.endSpeech();
  await shown;
  await document.fonts.ready;
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = theme;
  await expect
    .element(page.elementLocator(document.querySelector("#app")!))
    .toMatchScreenshot(`speech-bubble-${theme}`);
  surfaces.dispose();
});

it.each(["dawn", "hearth"] as const)("paints the paper speech bubble in %s", async (theme) => {
  let allShown!: () => void;
  const shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    look: () => "paper",
    onAllShown: allShown,
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech(
    "I kept the **kettle** warm.\nThe report is ready and the rain stops by evening.",
  );
  surfaces.endSpeech();
  await shown;
  await document.fonts.ready;
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = theme;
  await expect
    .element(page.elementLocator(document.querySelector("#app")!))
    .toMatchScreenshot(`speech-bubble-paper-${theme}`);
  surfaces.dispose();
});

it("shows the backlog toggle while the bubble is pointed at, and always once it receded", async () => {
  await page.viewport(400, 600);
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    dwellMs: 1500,
    backlog: { read: () => [{ who: "You", text: "Earlier" }] },
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("Hi.");
  surfaces.endSpeech();
  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  const opacity = () =>
    getComputedStyle(document.querySelector(".yui-bubble__backlog-toggle")!).opacity;
  await expect.poll(() => bubble.matches(".is-visible:not(.is-typing)")).toBe(true);

  expect(opacity()).toBe("0");
  await userEvent.hover(document.querySelector(".yui-bubble__box")!, { force: true });
  await expect.poll(opacity).toBe("1");
  await userEvent.unhover(document.querySelector(".yui-bubble__box")!);
  await expect.poll(() => bubble.classList.contains("is-receded"), { timeout: 5000 }).toBe(true);
  await expect.poll(opacity).toBe("1");
  surfaces.dispose();
});

const PAPER_LITERAL = {
  dawn: {
    sheet: "oklch(0.985 0.013 84)",
    ink: "oklch(0.22 0.01 70)",
    outline: "oklch(0.744 0.107 5) 0px 0px 0px 1.5px inset",
  },
  hearth: {
    sheet: "oklch(0.43 0.035 70)",
    ink: "oklch(0.95 0.012 80)",
    outline: "oklch(0.634 0.096 357) 0px 0px 0px 1.5px inset",
  },
} as const;

it.each([
  "dawn",
  "hearth",
] as const)("renders the paper look in %s as a sheet with the cloud's line, at the cloud box width", async (theme) => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = theme;
  const mount = document.querySelector<HTMLElement>(".yui-root")!;

  let allShown!: () => void;
  let shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const cloudSurfaces = createSurfaces({
    mount,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    look: () => "cloud",
    onAllShown: () => allShown(),
  });
  cloudSurfaces.beginSpeech();
  cloudSurfaces.pushSpeech("Short paper look check.");
  cloudSurfaces.endSpeech();
  await shown;
  await document.fonts.ready;
  const cloudWidth = document
    .querySelector<HTMLElement>(".yui-bubble__box")!
    .getBoundingClientRect().width;
  cloudSurfaces.dispose();

  shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const paperSurfaces = createSurfaces({
    mount,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    look: () => "paper",
    onAllShown: () => allShown(),
  });
  paperSurfaces.beginSpeech();
  paperSurfaces.pushSpeech("Short paper look check.");
  paperSurfaces.endSpeech();
  await shown;
  await document.fonts.ready;

  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const cloud = box.querySelector<SVGSVGElement>(".yui-cloud")!;
  const cloudGlow = box.querySelector<SVGSVGElement>(".yui-cloud-glow")!;

  expect(bubble.dataset.look).toBe("paper");
  expect(getComputedStyle(cloud).display).toBe("none");
  expect(getComputedStyle(cloudGlow).display).toBe("none");
  expect(getComputedStyle(box).backgroundColor).toBe(PAPER_LITERAL[theme].sheet);
  expect(getComputedStyle(box).boxShadow).toContain(PAPER_LITERAL[theme].outline);
  expect(getComputedStyle(box.querySelector(".yui-bubble__text")!).color).toBe(
    PAPER_LITERAL[theme].ink,
  );
  expect(box.getBoundingClientRect().width).toBe(cloudWidth);

  paperSurfaces.dispose();
});

it("rules a settled one-paragraph paper reply, and leaves a typing or multi-block reply on plain paper", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    look: () => "paper",
  });
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const text = document.querySelector<HTMLElement>(
    ".yui-bubble__scroll:not(.yui-bubble__measure) > .yui-bubble__text",
  )!;

  surfaces.beginSpeech();
  surfaces.pushSpeech("Line one.\nLine two.");
  // While she types, the sheet is plain: a second block could still arrive and take the rules away.
  expect(getComputedStyle(text).backgroundImage).toBe("none");
  surfaces.endSpeech();
  box.click();
  expect(getComputedStyle(text).backgroundImage).not.toBe("none");

  for (const multiBlock of [
    "First paragraph.\n\nSecond paragraph.",
    "> a quoted line",
    "- item one\n- item two",
  ]) {
    surfaces.beginSpeech();
    surfaces.pushSpeech(multiBlock);
    surfaces.endSpeech();
    box.click();
    expect(getComputedStyle(text).backgroundImage).toBe("none");
  }

  surfaces.dispose();
});

it.each([
  "dawn",
  "hearth",
] as const)("keeps every text colour at 4.5:1 on the paper sheet and on its inset blocks in %s", (theme) => {
  document.documentElement.dataset.theme = theme;
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    look: () => "paper",
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("A line.");
  const probe = document.createElement("span");
  document.querySelector(".yui-bubble__box")!.append(probe);
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const luminance = (token: string): number => {
    probe.style.color = `var(${token})`;
    canvas.fillStyle = getComputedStyle(probe).color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((byte) => {
      const c = byte / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const low: string[] = [];
  for (const under of ["--yui-paper", "--yui-group-bg"]) {
    for (const ink of ["text", "text-dim", "text-mute", "accent-ink", "danger"]) {
      const [dark, light] = [luminance(under), luminance(`--yui-${ink}`)].sort((x, y) => x - y);
      const ratio = (light + 0.05) / (dark + 0.05);
      if (ratio < 4.5) low.push(`${ink} on ${under}: ${ratio.toFixed(2)}`);
    }
  }
  expect(low).toEqual([]);
  surfaces.dispose();
});

it("lights the paper outline while she types and exposes empty alt text on the paper caret", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "hearth";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    look: () => "paper",
  });
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const text = document.querySelector<HTMLElement>(
    ".yui-bubble__scroll:not(.yui-bubble__measure) > .yui-bubble__text",
  )!;

  surfaces.beginSpeech();
  surfaces.pushSpeech("Still typing this line.");

  expect(getComputedStyle(box).boxShadow).toContain(
    "oklch(0.758 0.126 3 / 0.45) 0px 0px 0px 1.5px inset, oklch(0.634 0.096 357) 0px 0px 0px 1.5px inset",
  );
  expect(getComputedStyle(text, "::after").content).toBe('"|" / ""');

  surfaces.dispose();
});

it("measures the compact footprint at 400x600: no 132px floor, 8% anchor, 22/20/18 padding and 24vh cap", async () => {
  await page.viewport(400, 600);
  let allShown!: () => void;
  let shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    onAllShown: () => allShown(),
  });

  // Short one-line reply: no 132px floor, anchored at 8% (48px), padding 22/20/18.
  surfaces.beginSpeech();
  surfaces.pushSpeech("Short reply.");
  surfaces.endSpeech();
  await shown;
  await document.fonts.ready;

  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const boxStyle = getComputedStyle(box);
  const bubbleRect = bubble.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();

  expect(boxRect.height).toBeLessThan(100);
  expect([
    boxStyle.paddingTop,
    boxStyle.paddingRight,
    boxStyle.paddingBottom,
    boxStyle.paddingLeft,
  ]).toEqual(["22px", "20px", "18px", "20px"]);
  expect(Math.round(600 - bubbleRect.bottom)).toBe(48);

  // Long prose reply: pages inside the 24vh cap (144px in 600px window) with no scroll,
  // showing the chevron until the last page and never shrinking between pages.
  let allShownCount = 0;
  shown = new Promise<void>((resolve) => {
    allShown = () => {
      allShownCount += 1;
      resolve();
    };
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("Long line ".repeat(60));
  surfaces.endSpeech();
  box.click();

  const page0Height = Math.round(box.getBoundingClientRect().height);
  expect(page0Height).toBeLessThanOrEqual(146);
  expect(bubble.classList.contains("is-paged")).toBe(true);
  expect(bubble.classList.contains("is-scrollable")).toBe(false);
  expect(box.getAttribute("tabindex")).toBe("0");
  expect(box.querySelector(".yui-bubble__more")?.classList.contains("is-on")).toBe(true);
  expect(allShownCount).toBe(0);

  // Turn through the remaining unvoiced pages by clicking; height never shrinks.
  for (let i = 0; i < 30 && allShownCount === 0; i++) {
    box.click();
    expect(Math.round(box.getBoundingClientRect().height)).toBeGreaterThanOrEqual(page0Height);
    expect(Math.round(box.getBoundingClientRect().height)).toBeLessThanOrEqual(146);
  }
  await shown;
  expect(box.querySelector(".yui-bubble__more")?.classList.contains("is-on")).toBe(false);

  // Reply with a fenced code block: stays inside the 24vh cap and scrolls as today.
  shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech(`Here is the snippet:\n\n\`\`\`ts\n${"const value = 1;\n".repeat(16)}\`\`\``);
  surfaces.endSpeech();
  box.click();
  await shown;

  const codeBoxRect = box.getBoundingClientRect();
  expect(Math.round(codeBoxRect.height)).toBeLessThanOrEqual(146);
  expect(bubble.classList.contains("is-scrollable")).toBe(true);

  surfaces.dispose();
});

it("keeps Cloud plate fill, 132px floor and 30/28/32 padding in the message window at 400x600", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  let allShown!: () => void;
  const shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    bubbleDisplay: () => "keep",
    onAllShown: allShown,
  });
  surfaces.el.classList.add("yui-ui--message");

  surfaces.beginSpeech();
  surfaces.pushSpeech("Short reply.");
  surfaces.endSpeech();
  await shown;
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const shape = document.querySelector<SVGPathElement>(".yui-cloud__shape")!;
  const boxStyle = getComputedStyle(box);
  const rootStyle = getComputedStyle(document.documentElement);

  expect(box.getBoundingClientRect().height).toBeGreaterThanOrEqual(132);
  expect([
    boxStyle.paddingTop,
    boxStyle.paddingRight,
    boxStyle.paddingBottom,
    boxStyle.paddingLeft,
  ]).toEqual(["30px", "28px", "32px", "28px"]);
  expect(getComputedStyle(shape).fill).toBe(
    (() => {
      const probe = document.createElement("div");
      probe.style.color = rootStyle.getPropertyValue("--yui-cloud-plate");
      document.body.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    })(),
  );

  await expect
    .element(page.elementLocator(document.querySelector("#app")!))
    .toMatchScreenshot("speech-bubble-message-dawn");

  surfaces.dispose();
});

it("keeps Voice only hidden while speaking and reveals the fallback bubble cleanly at 400x600", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "voice_only",
    voiceAvailable: () => true,
    backlog: { read: () => [{ who: "You", text: "Earlier" }] },
  });
  const reply = { turn_id: "t1", event_name: "user.text_submitted" };
  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;

  surfaces.beginSpeech(reply);
  surfaces.pushSpeech("I checked the weather — rain clears by evening.");
  surfaces.endSpeech({ defer: true });
  expect(bubble.classList.contains("is-visible")).toBe(false);
  expect(bubble.classList.contains("is-receded")).toBe(true);
  expect(getComputedStyle(box).display).toBe("none");

  surfaces.finishSpeech({ played: false, failed: true });
  surfaces.showSpeechActions([
    { label: "Voice server not connected · Reconnect", onClick: () => {} },
  ]);
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 40));

  expect(bubble.classList.contains("is-visible")).toBe(true);
  const rect = box.getBoundingClientRect();
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.right).toBeLessThanOrEqual(400);
  expect(rect.height).toBeGreaterThan(40);
  expect(rect.height).toBeLessThan(200);

  surfaces.dispose();
});

it("pages voiced sentences by playback end, clamps quote on page 1 only, and restores parked pages", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  await document.fonts.ready;

  const mount = document.querySelector<HTMLElement>(".yui-root")!;
  const root = document.createElement("div");
  root.className = "yui-ui";
  root.innerHTML =
    '<div class="yui-bubble" hidden></div><span class="yui-bubble__sr" role="status" aria-live="polite"></span>';
  mount.appendChild(root);

  const bubbleEl = root.querySelector<HTMLElement>(".yui-bubble")!;
  const bubbleSr = root.querySelector<HTMLElement>(".yui-bubble__sr")!;
  let allShownCount = 0;
  const bubble = createSpeechBubble(
    { root, bubbleEl, bubbleSr },
    {
      compact: true,
      display: () => "keep",
      onAllShown: () => {
        allShownCount += 1;
      },
    },
  );

  const quoteSlot = createQuoteSlot(bubble.quote);
  const userQuote = createUserQuote({ slot: quoteSlot, bubble });
  const box = bubbleEl.querySelector<HTMLElement>(".yui-bubble__box")!;

  userQuote.show({
    text: "What can I make tonight with eggs and leftover rice in the fridge when I am tired?",
    images: 0,
    via: "text",
  });
  bubble.beginSpeech();
  const sentences = [
    "With eggs and leftover rice, fried rice is the fastest thing you can make tonight. ",
    "Heat the pan until it is properly hot, and be generous with the oil. ",
    "Pour the beaten egg in first, and add the rice while the egg is still half set. ",
    "Cold rice clumps, so give it thirty seconds in the microwave before it goes in.",
  ];
  sentences.forEach((s, i) => {
    bubble.pushSpeech(s, undefined, i);
  });
  bubble.endSpeech({ defer: true });

  // Whole reply is announced once in the screen-reader mirror.
  expect(bubbleSr.textContent).toBe(sentences.join("").trimEnd());
  expect(bubbleEl.classList.contains("is-paged")).toBe(true);
  expect(bubbleEl.classList.contains("is-quote-tight")).toBe(true);
  expect(getComputedStyle(bubble.quote).display).not.toBe("none");

  // First click completes page 0; second click does NOT turn because sentence 0 is voiced.
  box.click();
  const page0Text = bubble.text.textContent ?? "";
  expect(page0Text.length).toBeLessThan(sentences.join("").length);
  expect(box.querySelector(".yui-bubble__more")?.classList.contains("is-on")).toBe(true);
  box.click();
  expect(bubble.text.textContent).toBe(page0Text);

  // Voice ends page 0's last sentence -> turns to page 1; quote hides on page 2+.
  const page0LastIdx = sentences.reduce(
    (last, s, i) => (page0Text.includes(s.trim()) ? i : last),
    0,
  );
  bubble.speechPlayback({ sentence: page0LastIdx, type: "end" });
  box.click();
  const page1Text = bubble.text.textContent ?? "";
  expect(page1Text).not.toBe(page0Text);
  expect(getComputedStyle(bubble.quote).display).toBe("none");
  expect(allShownCount).toBe(0);

  // Park via aside and restoreSpeech -> restores page 1 whole and continues paging on playback.
  bubble.beginSpeech(undefined, { aside: true, parks: "new" });
  bubble.pushSpeech("One moment.");
  bubble.endSpeech();
  box.click();
  expect(bubble.text.textContent).toBe("One moment.");

  allShownCount = 0;
  bubble.restoreSpeech();
  expect(bubble.text.textContent).toBe(page1Text);
  expect(getComputedStyle(bubble.quote).display).toBe("none");

  // Finish remaining sentences to reach the last page and fire onAllShown once.
  for (let i = page0LastIdx + 1; i < sentences.length; i++) {
    bubble.speechPlayback({ sentence: i, type: "end" });
    box.click();
  }
  expect(allShownCount).toBe(1);

  userQuote.dispose();
  quoteSlot.dispose();
  bubble.dispose();
  root.remove();
});

it("turns unvoiced pages with Enter and Space when focused and leaves tabindex unset on one-page replies", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const text = document.querySelector<HTMLElement>(".yui-bubble__text")!;

  surfaces.beginSpeech();
  surfaces.pushSpeech("Fits on one page.");
  surfaces.endSpeech();
  expect(box.getAttribute("tabindex")).toBeNull();

  surfaces.beginSpeech();
  surfaces.pushSpeech(
    Array.from(
      { length: 8 },
      (_, i) => `Sentence ${i + 1} is moderately long to fill the box cleanly. `,
    ).join(""),
  );
  surfaces.endSpeech();
  expect(box.getAttribute("tabindex")).toBe("0");

  box.focus();
  box.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  const page0 = text.textContent ?? "";
  expect(page0.length).toBeGreaterThan(0);

  box.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  box.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  expect(text.textContent).not.toBe(page0);

  surfaces.dispose();
});

it("re-cuts paged prose without clipping when liftAboveInput shrinks the cap", async () => {
  await page.viewport(400, 800);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;

  surfaces.beginSpeech();
  for (let i = 1; i <= 12; i++) {
    surfaces.pushSpeech(`Sentence ${i} fills the compact bubble nicely across lines. `);
  }
  surfaces.endSpeech();
  box.click();

  const beforeText = document.querySelector<HTMLElement>(".yui-bubble__text")!.textContent ?? "";
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);

  // Opening the input triggers liftAboveInput (.is-above-input), shrinking the cap from 24vh (192px) to 20vh (160px).
  surfaces.summonInput();
  await new Promise((r) => setTimeout(r, 40));

  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);
  expect(Math.round(box.getBoundingClientRect().height)).toBeLessThanOrEqual(162);
  expect(
    (document.querySelector<HTMLElement>(".yui-bubble__text")!.textContent ?? "").length,
  ).toBeLessThan(beforeText.length);

  surfaces.dispose();
});

it("re-fits a parked paged line restored after the cap shrank while it was parked", async () => {
  await page.viewport(400, 800);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;

  surfaces.beginSpeech();
  for (let i = 1; i <= 12; i++) {
    surfaces.pushSpeech(`Sentence ${i} fills the compact bubble nicely across lines. `);
  }
  surfaces.endSpeech({ defer: true });
  box.click();
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);

  // A break-off line parks the paged line; the input opens and shrinks the cap while it is parked.
  surfaces.beginSpeech(undefined, { aside: true, parks: "new" });
  surfaces.pushSpeech("One moment.");
  surfaces.endSpeech({ defer: true });
  surfaces.summonInput();
  await new Promise((r) => setTimeout(r, 40));

  surfaces.restoreSpeech();
  await new Promise((r) => setTimeout(r, 40));

  expect(document.querySelector<HTMLElement>(".yui-bubble__text")!.textContent).toContain(
    "Sentence 1",
  );
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);
  // The 20vh cap with the input open (160px at 800px tall); an old min-height would hold the box above it.
  expect(Math.round(box.getBoundingClientRect().height)).toBeLessThanOrEqual(162);

  surfaces.dispose();
});

it("hides the reasoning disclosure after page 1 so later pages do not clip", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const listeners = new Set<(state: { text: string; live: boolean }) => void>();
  const reasoning = {
    get: () => ({ text: "Checking the calendar and notes first.", live: false }),
    subscribe: (cb: (state: { text: string; live: boolean }) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
    reasoning,
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;
  const think = document.querySelector<HTMLElement>(".yui-bubble__think")!;

  surfaces.beginSpeech();
  for (let i = 1; i <= 8; i++) {
    surfaces.pushSpeech(`Sentence ${i} is long enough to fill multiple pages cleanly. `);
  }
  surfaces.endSpeech();
  box.click();

  expect(getComputedStyle(think).display).not.toBe("none");
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);

  // Turn to page 2: reasoning disclosure hides so page 2 uses the full scroller height without clipping.
  box.click();
  box.click();
  expect(getComputedStyle(think).display).toBe("none");
  expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);

  surfaces.dispose();
});

it("places the paging chevron inside the bottom padding, clear of text and shown speech actions", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;
  const more = document.querySelector<HTMLElement>(".yui-bubble__more")!;

  surfaces.beginSpeech();
  surfaces.pushSpeech(
    Array.from(
      { length: 8 },
      (_, i) => `Sentence ${i + 1} fills the compact bubble cleanly. `,
    ).join(""),
  );
  surfaces.endSpeech();
  box.click();
  expect(more.classList.contains("is-on")).toBe(true);

  const boxRect = box.getBoundingClientRect();
  const scrollRect = scroll.getBoundingClientRect();
  const moreRect = more.getBoundingClientRect();
  expect(moreRect.top).toBeGreaterThanOrEqual(scrollRect.bottom);
  expect(moreRect.bottom).toBeLessThanOrEqual(boxRect.bottom);

  surfaces.showSpeechActions([
    { label: "Voice server not connected · Reconnect", onClick: () => {} },
  ]);
  const actions = document.querySelector<HTMLElement>(".yui-bubble__speech-action")!;
  const actionsBoxRect = box.getBoundingClientRect();
  const actionsRect = actions.getBoundingClientRect();
  const moreWithActionsRect = more.getBoundingClientRect();
  expect(moreWithActionsRect.top).toBeGreaterThanOrEqual(actionsRect.bottom);
  expect(moreWithActionsRect.bottom).toBeLessThanOrEqual(actionsBoxRect.bottom);

  surfaces.dispose();
});

it("pauses the unvoiced reading hold while keyboard focus is inside the box", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const text = document.querySelector<HTMLElement>(".yui-bubble__text")!;

  // Quote takes ~2 lines so page 0 fits only one short sentence (~16 chars -> 2000ms reading hold floor).
  surfaces.quoteUser({
    text: "What should we do after this long task finishes?",
    images: 0,
    via: "text",
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("Short first one. ");
  surfaces.pushSpeech("Second sentence overflows page one and lands on page two cleanly. ");
  surfaces.pushSpeech("Third sentence continues after that.");
  surfaces.endSpeech();
  box.click();

  const page0 = text.textContent ?? "";
  expect(page0.trim()).toBe("Short first one.");

  // Focus the box before the 2000ms hold elapses; after 2300ms page 0 must still be shown.
  box.focus();
  await new Promise((r) => setTimeout(r, 2300));
  expect(text.textContent).toBe(page0);

  // Blur resumes the hold and turns to page 1.
  box.blur();
  await new Promise((r) => setTimeout(r, 2300));
  expect(text.textContent).not.toBe(page0);

  surfaces.dispose();
});

it("wraps paged text identically to measurement with zero clipping across Japanese and English pages", async () => {
  await page.viewport(400, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;
  const measure = document.querySelector<HTMLElement>(".yui-bubble__measure")!;

  const ja300 =
    "ちなみに冷蔵庫にキムチが残っているなら、ご飯と一緒に炒めてから卵でとじると、味つけをほとんど足さなくてもちゃんとした一皿になるし、洗い物もフライパンひとつで済むから、疲れている日にはそっちのほうが楽かもしれないよ。さらにねぎを少し散らしてごま油を垂らすと香りも立って、温かいスープを添えれば夜食にもちょうどいいし、明日の朝に少し残しておいておにぎりにするのもおすすめだから、今夜は無理せず手早く作ってゆっくり休もうね。本当にそれがいちばんいいと思うし、食べ終わったらさっきの作業の続きを一緒に片づけてから、今日は早めに寝るようにしようね。それなら明日の朝もすっきり起きられるはずだよ。おやすみなさいまた明日。".slice(
      0,
      300,
    );
  const enLong =
    "With eggs and leftover rice, fried rice is the fastest thing you can make tonight. Heat the pan until it is properly hot, and be generous with the oil. Pour the beaten egg in first, and add the rice while the egg is still half set. Cold rice clumps, so give it thirty seconds in the microwave before it goes in. Season with salt and pepper, then run a little soy sauce down the side of the pan at the end. If you have spring onion, add it just before you turn off the heat so the smell stays.";

  for (const reply of [ja300, enLong]) {
    surfaces.beginSpeech();
    surfaces.pushSpeech(reply);
    surfaces.endSpeech();
    let pages = 0;
    for (let i = 0; i < 20; i++) {
      box.click();
      pages += 1;
      expect(getComputedStyle(scroll).textWrap).toBe(getComputedStyle(measure).textWrap);
      expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight);
      if (!box.querySelector(".yui-bubble__more")?.classList.contains("is-on")) break;
      box.click();
    }
    expect(pages).toBeGreaterThan(1);
  }

  surfaces.dispose();
});

it("does not re-cut or re-render a stopped pager after hideSpeech when layout or text scale changes", async () => {
  await page.viewport(400, 800);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });
  await document.fonts.ready;

  try {
    const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
    const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
    const scroll = document.querySelector<HTMLElement>(".yui-bubble__scroll")!;
    const text = document.querySelector<HTMLElement>(".yui-bubble__text")!;

    surfaces.beginSpeech();
    for (let i = 1; i <= 12; i++) {
      surfaces.pushSpeech(`Sentence ${i} fills the compact bubble nicely across lines. `);
    }
    surfaces.endSpeech();
    box.click();
    const shownBeforeHide = text.textContent ?? "";
    const minHeightBeforeHide = scroll.style.minHeight;
    expect(minHeightBeforeHide).not.toBe("");

    // hideSpeech stops the pager while the wrapper stays unhidden during its fade-out.
    surfaces.hideSpeech();
    expect(bubble.hidden).toBe(false);

    // Cap and text-scale changes while stopped must not run recutNow or reset minHeight on the fading bubble.
    surfaces.summonInput();
    document.documentElement.style.setProperty("--yui-text-scale", "1.4");
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    expect(scroll.style.minHeight).toBe(minHeightBeforeHide);
    expect(text.textContent).toBe(shownBeforeHide);
    expect(bubble.classList.contains("is-typing")).toBe(false);
  } finally {
    document.documentElement.style.removeProperty("--yui-text-scale");
    surfaces.dispose();
  }
});

it("centers the compact bubble within the width cap and 24vh (144px) height cap at 600x600", async () => {
  await page.viewport(600, 600);
  document.documentElement.dataset.theme = "dawn";
  const surfaces = createSurfaces({
    mount: document.querySelector<HTMLElement>(".yui-root")!,
    tool: noTool,
    compact: true,
    bubbleDisplay: () => "keep",
  });

  surfaces.beginSpeech();
  surfaces.pushSpeech("Long line ".repeat(60));
  surfaces.endSpeech();
  await document.fonts.ready;

  const bubble = document.querySelector<HTMLElement>(".yui-bubble")!;
  const box = document.querySelector<HTMLElement>(".yui-bubble__box")!;
  box.click();
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY) {
      animation.finish();
    } else {
      animation.pause();
      animation.currentTime = 0;
    }
  }
  await new Promise(requestAnimationFrame);

  const bubbleRect = bubble.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();
  expect(Math.abs((bubbleRect.left + bubbleRect.right) / 2 - 300)).toBeLessThanOrEqual(1);
  expect(bubbleRect.left).toBeGreaterThanOrEqual(0);
  expect(bubbleRect.right).toBeLessThanOrEqual(600);
  expect(bubbleRect.width).toBeLessThanOrEqual(600 * 0.78 + 1);
  expect(Math.round(boxRect.height)).toBeLessThanOrEqual(146);
  expect(Math.round(600 - bubbleRect.bottom)).toBe(48);

  surfaces.dispose();
});
