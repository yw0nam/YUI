import { beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../styles.css";
import "./message-window.css";
import { createSurfaces } from "../surfaces/surfaces";
import { noTool } from "../surfaces/test-helpers";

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
    keepBubbleUntilDismissed: () => true,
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
    keepBubbleUntilDismissed: () => true,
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

  // Long reply: click to complete typing immediately, verify 24vh cap (144px in 600px window) and scrollable.
  shown = new Promise<void>((resolve) => {
    allShown = resolve;
  });
  surfaces.beginSpeech();
  surfaces.pushSpeech("Long line ".repeat(60));
  surfaces.endSpeech();
  box.click();
  await shown;

  const longBoxRect = box.getBoundingClientRect();
  expect(Math.round(longBoxRect.height)).toBeLessThanOrEqual(146);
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
    keepBubbleUntilDismissed: () => true,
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
