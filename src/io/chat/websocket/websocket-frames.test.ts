/**
 * websocket-frames.test.ts — the fault checks name the field that makes a frame unreadable, in order.
 */

import { describe, expect, expectTypeOf, it } from "vitest";
import {
  askFrameFault,
  type PlaybackFrame,
  renderFrameFault,
  speechFrameFault,
  toolCallFrameFault,
} from "./websocket-frames";

describe("WebSocket frame fault checks", () => {
  it("renderFrameFault names source when segments are readable but source is not a string", () => {
    const frame = { segments: [], source: 7, turn_id: "t" } satisfies Record<string, unknown>;
    expect(renderFrameFault(frame)).toBe("source");
  });

  it("renderFrameFault checks segments before source and turn_id, and readable frames pass", () => {
    const allBad = { segments: null, source: 7, turn_id: 7 } satisfies Record<string, unknown>;
    expect(renderFrameFault(allBad)).toBe("segments");
    const clean = { segments: [], source: "test", turn_id: "t" } satisfies Record<string, unknown>;
    expect(renderFrameFault(clean)).toBeNull();
    expect(
      speechFrameFault({ segments: [], turn_id: "t" } satisfies Record<string, unknown>),
    ).toBeNull();
  });
});

it("toolCallFrameFault names the first unreadable field among id, turn_id, name and arguments", () => {
  expect(toolCallFrameFault({ id: 7, turn_id: 7, name: 7, arguments: 7 })).toBe("id");
  expect(toolCallFrameFault({ id: "c", turn_id: 7, name: 7, arguments: 7 })).toBe("turn_id");
  expect(toolCallFrameFault({ id: "c", turn_id: "t", name: 7, arguments: 7 })).toBe("name");
  expect(toolCallFrameFault({ id: "c", turn_id: "t", name: "look", arguments: null })).toBe(
    "arguments",
  );
  expect(
    toolCallFrameFault({ id: "c", turn_id: "t", name: "look", arguments: { at: "body" } }),
  ).toBeNull();
});

it("playback frame carries only a failed turn id", () => {
  expectTypeOf<PlaybackFrame>().toEqualTypeOf<{
    type: "playback";
    turn_id: string;
    ended: "failed";
  }>();
});

it.each([false, "true", 1, {}])("refuses an Ask question with multiple %j", (multiple) => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        questions: [
          {
            id: "q1",
            prompt: "Pick?",
            choices: [{ id: "a", label: "A" }],
            text: true,
            multiple,
          },
        ],
      },
    }),
  ).toBe("questions");
});
it.each([[undefined], [[]]])("refuses multiple without offered choices %j", (choices) => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        questions: [{ id: "q1", prompt: "Pick?", choices, text: true, multiple: true }],
      },
    }),
  ).toBe("questions");
});

it.each([
  [undefined],
  [[]],
])("refuses an Ask question with no choices and text false %j", (choices) => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        questions: [
          { id: "q1", prompt: "A", text: true },
          { id: "q2", prompt: "B", text: false, choices },
        ],
      },
    }),
  ).toBe("questions");
});

it.each([
  [{ multiple: true, choices: [{ id: "a", label: "A" }] }, null],
  [{ multiple: null }, null],
])("accepts an Ask question with multiple rules %j", (fields, expected) => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        questions: [{ id: "q1", prompt: "Pick?", text: true, ...fields }],
      },
    }),
  ).toBe(expected);
});

it.each([
  ["title is empty", { title: "" }, "title"],
  ["title is not a string", { title: 7 }, "title"],
  ["title exceeds 128 code points", { title: "😀".repeat(129) }, "title"],
  ["questions is missing", { questions: undefined }, "questions"],
  ["questions is empty", { questions: [] }, "questions"],
  [
    "questions exceeds 4",
    {
      questions: Array.from({ length: 5 }, (_, i) => ({
        id: `q${i}`,
        prompt: "Pick?",
        text: true,
      })),
    },
    "questions",
  ],
  [
    "question id repeats",
    {
      questions: [
        { id: "q1", prompt: "First?", text: true },
        { id: "q1", prompt: "Second?", text: true },
      ],
    },
    "questions",
  ],
  [
    "question id exceeds 64 code points",
    { questions: [{ id: "😀".repeat(65), prompt: "First?", text: true }] },
    "questions",
  ],
])("validates Ask title and questions when %s", (_rule, patch, expected) => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        questions: [{ id: "q1", prompt: "Pick?", text: true }],
        ...patch,
      },
    }),
  ).toBe(expected);
});

it("accepts an Ask with a valid optional title and 4 questions", () => {
  expect(
    askFrameFault({
      ask: {
        ask_id: "a",
        title: "Deploy checks",
        questions: Array.from({ length: 4 }, (_, i) => ({
          id: `q${i}`,
          prompt: `Step ${i}?`,
          text: true,
        })),
      },
    }),
  ).toBeNull();
});
