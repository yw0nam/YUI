// The row's boxes in WebKit with the real stylesheets: what a long value, a long name and a press near the switch do.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import "../../../styles.css";
import { DisclosureRow, type DisclosureRowProps } from "./disclosure-row";

let root: Root | undefined;

afterEach(() => {
  root?.unmount();
  document.documentElement.style.removeProperty("--yui-text-scale");
  document.body.innerHTML = "";
});

const LONG =
  "Sea breeze, first light, a long walk along the harbour and back again before breakfast";

function draw(label: string, value: string, width = 392) {
  const host = document.body.appendChild(document.createElement("div"));
  host.style.width = `${width}px`;
  const turned: boolean[] = [];
  const props: DisclosureRowProps = {
    label,
    value,
    switch: { checked: false, onCheckedChange: (on) => turned.push(on) },
    children: createElement("input", { "aria-label": "Time" }),
  };
  root = createRoot(host);
  flushSync(() => root!.render(createElement(DisclosureRow, props)));
  const box = (selector: string) => host.querySelector(selector)?.getBoundingClientRect();
  return { host, turned, box, details: host.querySelector("details") };
}

it.each([
  1, 1.4,
])("cuts a long value and keeps the chevron and the switch in the row at text size %s", (scale) => {
  document.documentElement.style.setProperty("--yui-text-scale", String(scale));
  const { host, box } = draw("Personality", LONG);
  const value = host.querySelector<HTMLElement>("[title]");
  expect(value).not.toBeNull();

  expect(value!.scrollWidth).toBeGreaterThan(value!.clientWidth);
  expect(host.scrollWidth).toBe(392);
  expect(box("summary > svg")!.width).toBe(16);
  expect(box("summary > svg")!.right).toBeLessThanOrEqual(box("[role=switch]")!.left);
  expect(box("[role=switch]")!.width).toBe(36);
  expect(box("[role=switch]")!.right).toBe(host.getBoundingClientRect().left + 378);
});

it("wraps a long name in full instead of cutting it", () => {
  document.documentElement.style.setProperty("--yui-text-scale", "1.4");
  const { host } = draw("On app switches and long stretches of work", "20 s · 5 min · 50 min", 320);
  const name = host.querySelector<HTMLElement>(".yui-row__label");
  expect(name).not.toBeNull();

  expect(name!.scrollWidth).toBeLessThanOrEqual(name!.clientWidth);
  expect(host.querySelector<HTMLElement>("[title]")!.clientWidth).toBeGreaterThan(100);
});

it("turns the switch by keyboard, and neither that nor a press beside it opens the row", async () => {
  const { host, box, details, turned } = draw("Greetings", "09:00");
  expect(details).not.toBeNull();
  host.querySelector<HTMLElement>("[role=switch]")!.focus();
  await userEvent.keyboard(" ");
  expect([turned, details!.open]).toEqual([[true], false]);

  const track = box("[role=switch]")!;
  const beside = document.elementFromPoint(track.right + 5, track.top - 5) as HTMLElement;
  beside.click();
  expect([turned, details!.open]).toEqual([[true], false]);

  host.querySelector("summary")!.focus();
  await userEvent.keyboard("{Enter}");
  expect([turned, details!.open]).toEqual([[true], true]);
});
