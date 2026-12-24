// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Icon } from "./icon";
import { ICON_ART } from "./icon-art";
import { iconMarkup } from "./icon-markup";

afterEach(cleanup);

it.each([
  ["voice", undefined, "20"],
  ["reset", 24, "24"],
] as const)("draws %s the same as a string and as JSX, hidden from the accessibility tree", (name, size, px) => {
  const host = document.createElement("div");
  host.innerHTML = iconMarkup(name, size);
  const icon = host.firstElementChild;

  expect(icon?.getAttribute("data-icon")).toBe(name);
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect([icon?.getAttribute("width"), icon?.getAttribute("height")]).toEqual([px, px]);
  expect(render(<Icon name={name} size={size} />).container.firstElementChild).toEqual(icon);
});

it("paints the art only with roles the tokens define", () => {
  const paints = Object.values(ICON_ART).flatMap((art) =>
    [...art.matchAll(/\s(?:fill|stroke)="([^"]*)"/g)].map(([, value]) => value),
  );
  const roles = [...new Set(paints)].filter((value) => value !== "none").sort();
  expect(roles).toEqual([
    "var(--yui-icon-blush)",
    "var(--yui-icon-butter)",
    "var(--yui-icon-cream)",
    "var(--yui-icon-ember)",
    "var(--yui-icon-lilac)",
    "var(--yui-icon-line)",
    "var(--yui-icon-mint)",
    "var(--yui-icon-peach)",
    "var(--yui-icon-plum)",
    "var(--yui-icon-rose)",
    "var(--yui-icon-sky)",
    "var(--yui-icon-sun)",
  ]);

  const tokens = readFileSync("src/ui/tokens.css", "utf8");
  expect(roles.filter((role) => !tokens.includes(`  ${role.slice(4, -1)}: `))).toEqual([]);
});
