// @vitest-environment jsdom
/** plugin-request-card.test.tsx — the Plugin request card's scroll fades follow its scroll boxes as they scroll and as the page resizes. */

import { act, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PluginRequestFrame } from "../../../../io/chat/tools/run/plugin-request-frame";
import type { AskWindowFrame } from "../../../../io/chat/tools/run/settings-request-frame";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import { buildAskWindow, disposeAskWindows } from "../window/ask-window-test-helpers";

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
});
afterEach(() => {
  disposeAskWindows();
  vi.useRealTimers();
});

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

it("fades each scroll box's edges as it scrolls and on each tick after the page resizes", () => {
  const w = buildAskWindow([frame]);
  const fixed = w.mount.querySelector<HTMLElement>(".yui-plugin-card__fixed")!;
  const body = w.mount.querySelector<HTMLElement>(".yui-plugin-card__body")!;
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

  // The page grows, then shrinks the fixed part, while the card shows.
  measured(body, 200);
  measured(fixed, 120);
  w.advance(1_000);

  expect([fades(body), fades(fixed)]).toEqual([
    [false, false],
    [false, true],
  ]);
});

const ASK: AskFrame = {
  type: "ask",
  ask: {
    ask_id: "a1",
    questions: [{ id: "q1", prompt: "Save where?", choices: [], text: true }],
  },
  expires_at: 300_000,
};

/** The window showing `frames`, with the Plugin request's key field and a way to type into it. */
function withKey(frames: AskWindowFrame[] = [frame]) {
  const w = buildAskWindow(frames);
  const screen = within(w.mount);
  const key = () => screen.getByLabelText<HTMLInputElement>("GITHUB_TOKEN");
  const type = (value: string) => act(() => void fireEvent.input(key(), { target: { value } }));
  return { ...w, screen, key, type };
}

it("sends the typed key on Allow after the time left ticks", () => {
  const w = withKey();
  w.type("ghp_1");
  w.advance(1_000);
  const variant = (name: string) =>
    w.screen.getByRole<HTMLButtonElement>("button", { name }).dataset.variant;
  expect([variant("Deny"), variant("Allow")]).toEqual(["soft", "outline"]);
  w.click(w.screen.getByRole("button", { name: "Allow" }));
  expect(w.answers.mock.calls).toEqual([
    [{ type: "plugin_request", request_id: "r1", allow: true, secrets: { GITHUB_TOKEN: "ghp_1" } }],
  ]);
});

it("keeps the typed key while the user pages away and back", () => {
  const w = withKey([frame, ASK]);
  w.type("ghp_1");
  w.click(w.screen.getByRole("button", { name: "Next request" }));
  w.click(w.screen.getByRole("button", { name: "Previous request" }));
  expect(w.key().value).toBe("ghp_1");
});

it("empties the key field when its card leaves", () => {
  const w = withKey([frame, ASK]);
  const field = w.key();
  w.type("ghp_1");
  w.set([ASK]);
  expect([field.isConnected, field.value]).toEqual([false, ""]);
});

it("draws the term and key icons on the risk line and a key label", () => {
  const w = withKey();
  const icon = (selector: string) =>
    w.mount.querySelector(`${selector} [data-icon]`)?.getAttribute("data-icon") ?? null;
  expect([icon(".yui-plugin-card__risk"), icon(".yui-plugin-card__key")]).toEqual(["term", "key"]);
});
