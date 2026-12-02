// @vitest-environment jsdom
/** ask-card.test.tsx — the Ask card in the Ask window: which Ask shows, what Send does, and when an Ask closes. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskFrame } from "../../io/chat/push/push-frames";
import { buildAskWindow, disposeAskWindows } from "../ask-window/ask-window-test-helpers";
import { setLocale } from "../i18n";

function frame(id: string, prompt = `Run ${id}?`, expires_at = 60_000): AskFrame {
  return {
    type: "ask",
    ask: {
      ask_id: id,
      prompt,
      choices: [
        { id: "once", label: "Allow Once", tone: "primary" },
        { id: "deny", label: "Deny", tone: "danger" },
      ],
      text: true,
    },
    expires_at,
  };
}

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  disposeAskWindows();
  vi.useRealTimers();
});

const build = (sent = true) => buildAskWindow([], { sent });

it("renders the supplied head and waits for set after an answer", () => {
  const w = build();
  w.set([frame("a"), frame("b")]);
  expect(w.prompt()).toBe("Run a?");

  w.choose("Allow Once");

  expect(w.answers).toHaveBeenCalledExactlyOnceWith({ ask_id: "a", choice: "once" });
  expect(w.prompt()).toBe("Run a?");
  w.set([frame("b")]);
  expect(w.prompt()).toBe("Run b?");
});

it("renders a changed head and the supplied next Ask", () => {
  const w = build();
  w.set([frame("a"), frame("b")]);
  w.set([frame("a", "Run a again?"), frame("b")]);
  expect(w.prompt()).toBe("Run a again?");

  w.choose("Allow Once");
  expect(w.prompt()).toBe("Run a again?");
  w.set([frame("b")]);
  expect(w.prompt()).toBe("Run b?");
  w.choose("Allow Once");
  expect(w.card()).not.toBeNull();
  w.set([]);
  expect(w.card()).toBeNull();
});

it("keeps an Ask whose answer was not sent and says why", () => {
  const w = build(false);
  w.set([frame("a")]);

  w.choose("Deny");

  expect([
    w.prompt(),
    w.screen.queryByRole("alert")?.textContent,
    w.choices()[1]!.getAttribute("aria-pressed"),
    w.button("Deny")!.disabled,
  ]).toEqual(["Run a?", "Couldn't send: the connection is down", "true", false]);
});

it("counts down to zero and waits for set at expiry", () => {
  const w = build();
  w.set([frame("a", "Run a?", 5_000), frame("b", "Run b?", 9_000)]);

  w.advance(4_999);
  expect([w.prompt(), w.timer()?.textContent]).toEqual(["Run a?", "0:01 left"]);
  w.advance(1);
  expect([w.prompt(), w.timer()?.textContent]).toEqual(["Run a?", "0:00 left"]);
  w.advance(4_000);
  expect(w.card()).not.toBeNull();
  w.set([]);
  expect(w.card()).toBeNull();
});

it("keeps an Ask without expires_at open and shows no time left", () => {
  const w = build();
  const { expires_at: _none, ...open } = frame("a");
  w.set([open]);

  w.advance(2 * 60 * 60 * 1000);
  expect([w.prompt(), w.timer()]).toEqual(["Run a?", null]);
});

it("an empty set hides the card", () => {
  const w = build();
  w.set([frame("a"), frame("b")]);
  expect(w.card()).not.toBeNull();
  w.set([]);
  expect(w.card()).toBeNull();
});

it.each(["same object", "equal content"])("keeps focus and draft for a %s head", (kind) => {
  const w = build();
  const head = frame("a");
  w.set([head]);
  const field = w.field()!;
  field.focus();
  w.type("my draft");
  w.set([kind === "same object" ? head : structuredClone(head), frame("b")]);
  expect(document.activeElement).toBe(field);
  expect(w.field()?.value).toBe("my draft");
});

it("marks the prompt while more of it sits below its visible part", () => {
  const w = build();
  w.set([frame("a")]);
  const head = w.title()!;
  Object.defineProperties(head, {
    scrollHeight: { value: 300 },
    clientHeight: { value: 100 },
  });
  const scrollTo = (top: number) => {
    head.scrollTop = top;
    head.dispatchEvent(new Event("scroll"));
    return head.classList.contains("is-clipped");
  };

  expect([scrollTo(0), scrollTo(200)]).toEqual([true, false]);
});

it("enables retry with the draft and no error when the answered head is sent again", () => {
  const w = build();
  w.set([frame("a")]);
  w.type("my draft");
  w.choose("Allow Once");
  expect(w.button("Allow Once")!.disabled).toBe(true);

  w.set([frame("a")]);

  expect([
    w.field()?.value,
    w.button("Allow Once")!.disabled,
    w.screen.queryByRole("alert"),
  ]).toEqual(["my draft", false, null]);
  w.click(w.button("Allow Once"));
  expect(w.answers.mock.calls).toEqual([
    [{ ask_id: "a", choice: "once", text: "my draft" }],
    [{ ask_id: "a", choice: "once", text: "my draft" }],
  ]);
});

it.each([
  { first: true, second: false, error: undefined },
  { first: false, second: true, error: "Couldn't send: the connection is down" },
])("appends Answer handlers and takes the first result: $first", ({ first, second, error }) => {
  const w = build(first);
  const next = vi.fn(() => second);
  w.view.onAnswer(next);
  w.set([frame("a")]);
  w.choose("Allow Once");
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({ ask_id: "a", choice: "once" });
  expect(next).toHaveBeenCalledExactlyOnceWith({ ask_id: "a", choice: "once" });
  expect(w.screen.queryByRole("alert")?.textContent).toBe(error);
});
