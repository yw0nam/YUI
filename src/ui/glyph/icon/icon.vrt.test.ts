import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import "../../../styles.css";
import { ICON_ART, type IconName } from "./icon-art";
import { iconMarkup } from "./icon-markup";

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.body.innerHTML = "";
});

const LIGHT = "oklch(0.99 0.005 85)";

it.each([
  ["voice", [`${LIGHT} 6px`, "none 6px"]],
  ["reset", ["none 10px", "none 6px", `${LIGHT} 6px`]],
] as const)("outlines %s with a fill behind its filled shapes and none behind its open lines", (name, expected) => {
  document.body.innerHTML = iconMarkup(name);

  const outline = [...document.querySelectorAll(".yui-icon__outline > *")].map((shape) => {
    const { fill, strokeWidth } = getComputedStyle(shape);
    return `${fill} ${strokeWidth}`;
  });
  expect(outline).toEqual(expected);
});

it.each(["dawn", "hearth"])("draws every icon of the family (%s)", async (theme) => {
  if (theme === "hearth") document.documentElement.dataset.theme = "hearth";
  const names = Object.keys(ICON_ART) as IconName[];
  document.body.innerHTML = `<div data-testid="sheet">${names.map((name) => iconMarkup(name, 24)).join("")}</div>`;
  const sheet = document.querySelector<HTMLElement>("[data-testid=sheet]")!;
  sheet.style.cssText =
    "display: grid; grid-template-columns: repeat(11, 24px); gap: 6px; width: max-content; padding: 6px; background: var(--yui-panel-bg)";

  expect(document.querySelectorAll(".yui-icon")).toHaveLength(44);
  await expect.element(page.getByTestId("sheet")).toMatchScreenshot(`icons-${theme}`);
});
