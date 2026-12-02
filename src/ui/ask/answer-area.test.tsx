// @vitest-environment jsdom
/** answer-area.test.tsx — an Ask's answer area in the Ask window: choices, the field's Enter, the send label, and what an Answer carries. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Ask } from "../../contract";
import { buildAskWindow, disposeAskWindows } from "../ask-window/ask-window-test-helpers";
import { setLocale } from "../i18n";

const ASK: Ask = {
  ask_id: "a1",
  prompt: "Allow this command?",
  choices: [
    { id: "allow", label: "Allow", tone: "primary" },
    { id: "deny", label: "Deny", tone: "danger" },
  ],
  text: true,
};

beforeEach(() => setLocale("en"));
afterEach(() => {
  disposeAskWindows();
  vi.restoreAllMocks();
});

function build(ask: Ask = ASK) {
  const w = buildAskWindow([{ type: "ask", ask }]);
  const area = () => w.page()!.querySelector<HTMLElement>(".yui-answer")!;
  const pick = (index: number) => w.click(w.choices()[index]);
  return {
    ...w,
    area,
    pick,
    sent: () => (w.answers.mock.calls as unknown[][]).map(([answer]) => answer),
  };
}

it.each([
  ["Enter sends", { key: "Enter" }, [{ ask_id: "a1", choice: "deny", text: "use pnpm" }]],
  ["Shift+Enter does not send", { key: "Enter", shiftKey: true }, []],
  ["Enter during IME composition does not send", { key: "Enter", isComposing: true }, []],
])("%s", (_name, init, calls) => {
  const w = build();
  w.pick(1);
  w.type("  use pnpm ");

  w.key(init.key, w.field()!, init);

  expect(w.sent()).toEqual(calls);
});

it("labels send with the picked choice, else Send, and disables it until there is something to send", () => {
  const w = build();
  const send = w.send()!;
  expect([send.textContent, send.disabled]).toEqual(["Send", true]);

  w.pick(1);
  expect([send.textContent, send.disabled, send.classList.contains("is-danger")]).toEqual([
    "Deny",
    false,
    true,
  ]);

  w.pick(1);
  w.type("hello");
  expect([send.textContent, send.disabled]).toEqual(["Send", false]);
});

it("takes no text when the ask refuses it", () => {
  const w = build({ ...ASK, text: false });
  expect(w.field()).toBe(null);

  w.pick(0);
  w.click(w.send());

  expect(w.sent()).toEqual([{ ask_id: "a1", choice: "allow" }]);
});

it("renders the prompt as Markdown under the heading the area is labelled by", () => {
  const w = build({
    ...ASK,
    prompt: "**Dangerous** command\n\n```\nrm -rf build\n```",
  });
  const prompt = w.title()!;
  expect(w.area().getAttribute("aria-labelledby")).toBe(prompt.id);

  expect([
    prompt.getAttribute("role"),
    prompt.querySelector("strong")?.textContent,
    prompt.querySelector("pre")?.textContent,
  ]).toEqual(["heading", "Dangerous", "rm -rf build\n"]);
});

it("sizes the field to its text, and an empty field to one line whatever its placeholder wraps to", () => {
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
  // jsdom lays nothing out; an empty field's scrollHeight counts its wrapped placeholder in Chromium.
  vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(89);
  const w = build({
    ...ASK,
    placeholder: "Reply with the number, the option text, or your own answer.",
  });
  for (const frame of frames) frame(0);
  const empty = w.field()!.style.height;
  w.type("two\nlines");

  expect([empty, w.field()!.style.height]).toEqual(["", "91px"]);
});

it("toggles multiple picks with checks, a count and danger feedback", () => {
  const w = build({ ...ASK, multiple: true });
  const send = w.send()!;
  const group = w.area().querySelector('[role="group"]')!;
  expect(document.getElementById(group.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "Choose one or more",
  );
  expect([...w.area().children].map((child) => child.className)).toEqual([
    "yui-answer__multiple",
    "yui-answer__choices",
    "yui-answer__composer",
    "yui-answer__hint",
  ]);
  expect([send.textContent, send.disabled]).toEqual(["Send", true]);
  w.pick(1);
  expect([send.textContent, send.classList.contains("is-danger")]).toEqual(["Deny", true]);
  w.pick(0);
  expect(send.textContent).toBe("Send 2");
  expect(
    [...group.querySelectorAll("button")].map((b) => [
      b.getAttribute("aria-pressed"),
      b.querySelector("svg")?.getAttribute("aria-hidden"),
    ]),
  ).toEqual([
    ["true", "true"],
    ["true", "true"],
  ]);
  w.pick(1);
  expect([send.textContent, send.classList.contains("is-danger")]).toEqual(["Allow", false]);
  w.pick(0);
  expect([send.textContent, send.disabled]).toEqual(["Send", true]);
});

it.each([
  [[1, 0], "", { choices: ["allow", "deny"] }],
  [[1, 0], " why ", { choices: ["allow", "deny"], text: "why" }],
  [[0], "", { choices: ["allow"] }],
  [[], " why ", { text: "why" }],
])("sends multiple picks %j in Ask order with text %j", (indices, text, expected) => {
  const w = build({ ...ASK, multiple: true });
  if (text) w.type(text);
  for (const index of indices) w.pick(index);
  w.click(w.send());
  expect(w.sent()).toEqual([{ ask_id: "a1", ...expected }]);
});
