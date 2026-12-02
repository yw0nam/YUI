// @vitest-environment jsdom
/** plugin-request-card.test.ts — the Plugin request card's scroll fades follow its scroll boxes as they scroll and as the slot resizes. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PluginRequestFrame } from "../../io/chat/tools/plugins/plugin-request-frame";
import { setLocale } from "../i18n";
import { createPluginRequestCard } from "./plugin-request-card";

const frame: PluginRequestFrame = {
  type: "plugin_request",
  request_id: "r1",
  name: "Yui",
  kind: "add",
  expected_generation: null,
  expires_at: 60_000,
  plugin: {
    id: "github-prs",
    description: "Watches pull requests.",
    servers: [{ name: "github", command: "node server.mjs", was: null }],
    files: [],
    env: [],
    secrets: [{ name: "GITHUB_TOKEN", saved: false }],
    skills: [],
  },
};

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  setLocale("en");
  document.body.innerHTML = "";
});
afterEach(() => vi.useRealTimers());

/** A scroll box whose content is 200px tall and whose visible height the test sets. */
function measured(box: HTMLElement, visible: number): void {
  Object.defineProperties(box, {
    scrollHeight: { configurable: true, value: 200 },
    clientHeight: { configurable: true, value: visible },
  });
}

const fades = (box: HTMLElement) => [
  box.classList.contains("is-clipped-above"),
  box.classList.contains("is-clipped"),
];

it("fades each scroll box's edges as it scrolls and on each tick after the slot resizes", () => {
  const mount = document.createElement("div");
  document.body.append(mount);
  const title = document.createElement("div");
  const time = document.createElement("span");
  const card = createPluginRequestCard({ mount, head: { title, time } });
  card.set(frame);
  const fixed = mount.querySelector<HTMLElement>(".yui-plugin-card__fixed")!;
  const body = mount.querySelector<HTMLElement>(".yui-plugin-card__body")!;
  measured(body, 100);
  const scrollTo = (top: number) => {
    body.scrollTop = top;
    body.dispatchEvent(new Event("scroll"));
    return fades(body);
  };
  expect([scrollTo(50), scrollTo(0)]).toEqual([
    [true, true],
    [false, true],
  ]);

  // The slot grows, then shrinks the fixed part, while the card shows.
  measured(body, 200);
  measured(fixed, 120);
  vi.advanceTimersByTime(1_000);

  expect([fades(body), fades(fixed)]).toEqual([
    [false, false],
    [false, true],
  ]);
  card.dispose();
});
