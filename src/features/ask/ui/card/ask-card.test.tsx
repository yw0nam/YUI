// @vitest-environment jsdom
/** ask-card.test.tsx — the Ask card in the Ask window: which Ask shows, what Send does, and when an Ask closes. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AskFrame } from "../../../../io/chat/websocket/websocket-frames";
import { setLocale } from "../../../../ui/i18n";
import {
  type AskWindowHarness,
  buildAskWindow,
  disposeAskWindows,
} from "../window/ask-window-test-helpers";

function frame(id: string, prompt = `Run ${id}?`, expires_at = 60_000): AskFrame {
  return {
    type: "ask",
    ask: {
      ask_id: id,
      questions: [
        {
          id: "q1",
          prompt,
          choices: [
            { id: "once", label: "Allow Once", tone: "primary" },
            { id: "deny", label: "Deny", tone: "danger" },
          ],
          text: true,
        },
      ],
    },
    expires_at,
  };
}

function multiFrame(
  id = "m1",
  overrides: Partial<AskFrame["ask"]> = {},
  expires_at = 60_000,
): AskFrame {
  return {
    type: "ask",
    ask: {
      ask_id: id,
      title: "Deploy checklist",
      questions: [
        {
          id: "target",
          prompt: "Which target?",
          choices: [
            { id: "staging", label: "Staging" },
            { id: "prod", label: "Production", tone: "danger" },
          ],
          text: false,
        },
        {
          id: "checks",
          prompt: "Which checks?",
          choices: [
            { id: "unit", label: "Unit" },
            { id: "smoke", label: "Smoke" },
          ],
          multiple: true,
          text: true,
          placeholder: "Extra flags…",
        },
        {
          id: "note",
          prompt: "Release note?",
          choices: [],
          text: true,
          placeholder: "Short note…",
        },
      ],
      ...overrides,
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

/** The accessible names of the question numbers that say their question is answered. */
const answered = (w: AskWindowHarness) =>
  w.screen
    .queryAllByRole("button", { name: /, answered$/ })
    .map((b) => b.getAttribute("aria-label"));

const build = (sent = true) => buildAskWindow([], { sent });

it("renders the supplied head and waits for set after an answer", () => {
  const w = build();
  w.set([frame("a"), frame("b")]);
  expect(w.prompt()).toBe("Run a?");

  w.choose("Allow Once");

  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "a",
    answers: { q1: { choice: "once" } },
  });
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
    [{ ask_id: "a", answers: { q1: { choice: "once", text: "my draft" } } }],
    [{ ask_id: "a", answers: { q1: { choice: "once", text: "my draft" } } }],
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
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "a",
    answers: { q1: { choice: "once" } },
  });
  expect(next).toHaveBeenCalledExactlyOnceWith({
    ask_id: "a",
    answers: { q1: { choice: "once" } },
  });
  expect(w.screen.queryByRole("alert")?.textContent).toBe(error);
});

it("renders a 1-question Ask with its prompt in the head and no question bar", () => {
  const w = build();
  w.set([frame("a")]);
  expect(w.prompt()).toBe("Run a?");
  expect(w.mount.querySelector(".yui-ask-qbar")).toBeNull();
});

it("pages a 3-question Ask preserving picks and drafts, gates batch Send until all 3 are answered, and submits one Answer", () => {
  const w = build();
  w.set([multiFrame()]);

  expect(w.prompt()).toBe("Deploy checklist");
  expect([w.screen.queryByText("Question 1/3") !== null, answered(w)]).toEqual([true, []]);

  const send = () => w.screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ });
  expect([send().disabled, send().dataset.variant]).toEqual([true, "primary"]);

  // Q1: pick Production (danger)
  w.click(w.choices()[1]);
  expect(answered(w)).toEqual(["Question 1, answered"]);
  expect(send().disabled).toBe(true);

  // Move to Q2 via its number
  w.click(w.button("Question 2"));
  expect(w.screen.queryByText("Question 2/3")).not.toBeNull();
  w.click(w.choices()[0]);
  w.click(w.choices()[1]);
  w.type("--strict");
  expect(answered(w)).toEqual(["Question 1, answered", "Question 2, answered"]);
  expect(send().disabled).toBe(true);

  // Move to Q3 via its number
  w.click(w.button("Question 3"));
  expect(w.screen.queryByText("Question 3/3")).not.toBeNull();
  w.type("Shipped");

  expect(answered(w)).toEqual([
    "Question 1, answered",
    "Question 2, answered",
    "Question 3, answered",
  ]);
  expect(send().disabled).toBe(false);
  expect(send().textContent).toBe("Send (3)");
  expect(send().dataset.variant).toBe("danger");

  // Flip back to Q1 and Q2 to confirm picks and drafts stayed intact
  w.click(w.button("Question 1, answered"));
  expect(w.choices()[1]!.getAttribute("aria-pressed")).toBe("true");
  w.click(w.button("Question 2, answered"));
  expect(w.choices().map((c) => c.getAttribute("aria-pressed"))).toEqual(["true", "true"]);
  expect(w.field()?.value).toBe("--strict");

  w.click(send());
  expect(w.answers).toHaveBeenCalledExactlyOnceWith({
    ask_id: "m1",
    answers: {
      target: { choice: "prod" },
      checks: { choices: ["unit", "smoke"], text: "--strict" },
      note: { text: "Shipped" },
    },
  });
  expect(send().disabled).toBe(true);
});

it("steps several questions by their numbers alone, whose focus the arrow keys carry along", () => {
  const w = build();
  w.set([multiFrame()]);
  const names = w.screen
    .getAllByRole("button")
    .filter((b) => w.card()?.contains(b))
    .map((b) => b.getAttribute("aria-label") ?? b.textContent);
  w.button("Question 1")?.focus();
  const focused = ["ArrowRight", "ArrowRight", "ArrowLeft"].map((key) => {
    w.key(key, document.activeElement!);
    return document.activeElement?.getAttribute("aria-label");
  });
  expect({ names, focused }).toEqual({
    names: ["Question 1", "Question 2", "Question 3", "1Staging", "2Production", "Send"],
    focused: ["Question 2", "Question 3", "Question 2"],
  });
});

it("resets a reused question id when its content changes while keeping unchanged questions and identical republishes", () => {
  const w = build();
  const initial = multiFrame();
  w.set([initial]);

  // Answer Q1 and Q2
  w.click(w.choices()[0]);
  w.click(w.button("Question 2"));
  w.click(w.choices()[0]);
  w.type("keep me");

  // Identical republish keeps everything
  w.set([structuredClone(initial)]);
  expect(w.field()?.value).toBe("keep me");
  expect(w.choices()[0]!.getAttribute("aria-pressed")).toBe("true");
  expect(answered(w)).toEqual(["Question 1, answered", "Question 2, answered"]);

  // Replace Ask changing Q1 prompt while keeping Q2 & Q3 identical
  const updated = structuredClone(initial);
  updated.ask.questions[0]!.prompt = "Which target really?";
  w.set([updated]);

  // Q2 still answered and kept its draft
  expect(w.field()?.value).toBe("keep me");
  expect(w.choices()[0]!.getAttribute("aria-pressed")).toBe("true");
  expect(answered(w)).toEqual(["Question 2, answered"]);

  // Q1 was reset
  w.click(w.button("Question 1"));
  expect(w.choices()[0]!.getAttribute("aria-pressed")).toBe("false");
});

it("handles __proto__ question ids safely", () => {
  const w = build();
  const protoAsk: AskFrame = {
    type: "ask",
    ask: {
      ask_id: "p1",
      questions: [
        { id: "__proto__", prompt: "First?", choices: [{ id: "a", label: "A" }], text: false },
        { id: "q2", prompt: "Second?", choices: [{ id: "b", label: "B" }], text: false },
      ],
    },
  };
  w.set([protoAsk]);
  w.click(w.choices()[0]);
  w.click(w.button("Question 2"));
  w.click(w.choices()[0]);
  const send = w.screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ });
  w.click(send);
  expect(w.answers).toHaveBeenCalledTimes(1);
  const sent = (w.answers.mock.calls as unknown[][])[0]![0] as {
    ask_id: string;
    answers: Record<string, unknown>;
  };
  expect(sent.ask_id).toBe("p1");
  expect(Object.hasOwn(sent.answers, "__proto__")).toBe(true);
  expect(sent.answers).toEqual(
    Object.fromEntries([
      ["__proto__", { choice: "a" }],
      ["q2", { choice: "b" }],
    ]),
  );
});
