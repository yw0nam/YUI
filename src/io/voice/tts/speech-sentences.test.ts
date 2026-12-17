/**
 * speech-sentences.test.ts — one line cut into closed sentences: each one's raw markdown slice and
 * the words the voice says, with links whole on both sides and a link's label never split.
 */

import { describe, expect, it } from "vitest";
import { createSpeechSentences, type SpeechSentence } from "./speech-sentences";

/** Every sentence the line closes, pushed as the reply arrives and ended at the last delta. */
function cut(...deltas: string[]): SpeechSentence[] {
  const line = createSpeechSentences();
  const out = deltas.flatMap((delta) => line.push(delta));
  return [...out, ...line.flush()];
}

describe("createSpeechSentences — slices beside the spoken text", () => {
  it("cuts on the segmenter and gives each sentence its raw markdown slice", () => {
    const line = createSpeechSentences();

    expect(line.push("Hi the")).toEqual([]);
    expect(line.push('re. See [Docs](https://a.b/c "Intro. More"). ')).toEqual([
      { slice: "Hi there.", spoken: "Hi there." },
    ]);
    expect(line.push("Bye")).toEqual([
      { slice: ' See [Docs](https://a.b/c "Intro. More").', spoken: "See Docs." },
    ]);
    expect(line.flush()).toEqual([{ slice: " Bye", spoken: "Bye" }]);
  });

  it("shows emoji in the slice and leaves them out of the spoken text", () => {
    expect(cut("잘 왔어 ✨")).toEqual([{ slice: "잘 왔어 ", spoken: "잘 왔어" }]);
  });

  it("keeps a sentence that ends right before a link in its own slice", () => {
    expect(cut("こんにちは。[Docs](https://a.b/c)を見て。ありがとう。")).toEqual([
      { slice: "こんにちは。", spoken: "こんにちは。" },
      { slice: "[Docs](https://a.b/c)を見て。", spoken: "Docsを見て。" },
      { slice: "ありがとう。", spoken: "ありがとう。" },
    ]);
  });

  it("joins a cut inside a link's label, speaking the range as it stands", () => {
    expect(cut("[定義。これは説明](https://a.b/c)を読んで。")).toEqual([
      {
        slice: "[定義。これは説明](https://a.b/c)を読んで。",
        spoken: "定義。これは説明を読んで。",
      },
    ]);
  });
});

describe("createSpeechSentences — a code block or a table is shown and not spoken", () => {
  const CLOSED_FENCE: SpeechSentence[] = [
    { slice: "Before.", spoken: "Before." },
    { slice: "\n```\n", spoken: "" },
    { slice: "code\n", spoken: "" },
    { slice: "```\n", spoken: "" },
    { slice: "After.", spoken: "After." },
  ];

  const CLOSED_FENCE_TEXT = "✨Before.\n```\ncode\n```\nAfter.";

  it.each<[string, string[], SpeechSentence[], string?]>([
    [
      "a closed backtick fence between two sentences",
      [CLOSED_FENCE_TEXT],
      CLOSED_FENCE,
      "Before.\n```\ncode\n```\nAfter.",
    ],
    ["the same text one character per delta", [...CLOSED_FENCE_TEXT], CLOSED_FENCE],
    [
      "a tilde fence",
      ["Before.\n~~~\ncode\n~~~\nAfter."],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\n~~~\n", spoken: "" },
        { slice: "code\n", spoken: "" },
        { slice: "~~~\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "a fence indented three spaces",
      ["Before.\n   ```\ncode\n   ```\nAfter."],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\n   ```\n", spoken: "" },
        { slice: "code\n", spoken: "" },
        { slice: "   ```\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "an unclosed fence at the end",
      ["Before.\n```\ncode"],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\n```\n", spoken: "" },
        { slice: "code", spoken: "" },
      ],
    ],
    [
      "a table between two sentences, then a blank line",
      ["Before.\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\nAfter."],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\n| a | b |\n", spoken: "" },
        { slice: "| - | - |\n", spoken: "" },
        { slice: "| 1 | 2 |\n", spoken: "" },
        { slice: "| 3 | 4 |\n", spoken: "" },
        { slice: "\nAfter.", spoken: "After." },
      ],
    ],
    [
      "a header with no leading pipe is spoken",
      ["Before.\nName | Age\n| --- | --- |\n| A | 1 |\nAfter."],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\nName | Age", spoken: "Name | Age" },
        { slice: "\n| --- | --- |\n", spoken: "" },
        { slice: "| A | 1 |\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "prose directly after a table row with no blank line",
      ["| a |\n| - |\n| 1 |\nAfter."],
      [
        { slice: "| a |\n", spoken: "" },
        { slice: "| - |\n", spoken: "" },
        { slice: "| 1 |\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "a fence directly after a table row",
      ["| a |\n| - |\n| 1 |\n```\ncode\n```\nAfter."],
      [
        { slice: "| a |\n", spoken: "" },
        { slice: "| - |\n", spoken: "" },
        { slice: "| 1 |\n", spoken: "" },
        { slice: "```\n", spoken: "" },
        { slice: "code\n", spoken: "" },
        { slice: "```\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "a fence whose info string holds a pipe, directly after a table row",
      ["| a |\n| - |\n| 1 |\n```js | x\ncode\n```\nAfter."],
      [
        { slice: "| a |\n", spoken: "" },
        { slice: "| - |\n", spoken: "" },
        { slice: "| 1 |\n", spoken: "" },
        { slice: "```js | x\n", spoken: "" },
        { slice: "code\n", spoken: "" },
        { slice: "```\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "a CRLF fence",
      ["Before.\r\n```\r\ncode\r\n```\r\nAfter."],
      [
        { slice: "Before.", spoken: "Before." },
        { slice: "\r\n```\r\n", spoken: "" },
        { slice: "code\r\n", spoken: "" },
        { slice: "```\r\n", spoken: "" },
        { slice: "After.", spoken: "After." },
      ],
    ],
    [
      "a CRLF table",
      ["| a | b |\r\n| - | - |\r\n| 1 | 2 |\r\n\r\nAfter."],
      [
        { slice: "| a | b |\r\n", spoken: "" },
        { slice: "| - | - |\r\n", spoken: "" },
        { slice: "| 1 | 2 |\r\n", spoken: "" },
        { slice: "\r\nAfter.", spoken: "After." },
      ],
    ],
    [
      "a delimiter row whose cell count differs from its header",
      ["| a | b |\n| - |\n| 1 | 2 |\nAfter."],
      [
        { slice: "| a | b |", spoken: "| a | b |" },
        { slice: "\n| - |", spoken: "| - |" },
        { slice: "\n| 1 | 2 |", spoken: "| 1 | 2 |" },
        { slice: "\nAfter.", spoken: "After." },
      ],
    ],
    [
      "a delimiter row as the first line",
      ["| - | - |\n| 1 | 2 |"],
      [
        { slice: "| - | - |", spoken: "| - | - |" },
        { slice: "\n| 1 | 2 |", spoken: "| 1 | 2 |" },
      ],
    ],
    [
      "a one-column table",
      ["| a |\n| - |\n| 1 |"],
      [
        { slice: "| a |\n", spoken: "" },
        { slice: "| - |\n", spoken: "" },
        { slice: "| 1 |", spoken: "" },
      ],
    ],
    [
      "a pipe-led line with no dash is not a delimiter row",
      ["| | |"],
      [{ slice: "| | |", spoken: "| | |" }],
    ],
    [
      "an indented delimiter-shaped line is not a delimiter row",
      ["    | - | - |"],
      [{ slice: "    | - | - |", spoken: "| - | - |" }],
    ],
    [
      "backticks closed on one line are inline text",
      ["```foo``` is inline."],
      [{ slice: "```foo``` is inline.", spoken: "```foo``` is inline." }],
    ],
    [
      "a pipe-led line with no delimiter row after it",
      ["| a | b |"],
      [{ slice: "| a | b |", spoken: "| a | b |" }],
    ],
    [
      "a list item and a horizontal rule",
      ["- milk\n---"],
      [
        { slice: "- milk", spoken: "- milk" },
        { slice: "\n---", spoken: "---" },
      ],
    ],
  ])("%s", (_label, deltas, expected, joined) => {
    const sentences = cut(...deltas);
    expect(sentences).toEqual(expected);
    if (joined !== undefined) {
      expect(sentences.map((sentence) => sentence.slice).join("")).toBe(joined);
    }
  });
});

describe("createSpeechSentences — the held rest", () => {
  it("reports the spoken text no sentence has closed yet", () => {
    const line = createSpeechSentences();
    expect(line.push("One. Two. tail")).toEqual([{ slice: "One.", spoken: "One." }]);

    expect(line.held()).toBe("Two. tail");
    expect(line.flush()).toEqual([{ slice: " Two. tail", spoken: "Two. tail" }]);
    expect(line.held()).toBe("");
  });

  it("holds a sentence its link cut joins, with the label's own spacing", () => {
    const line = createSpeechSentences();
    expect(line.push("Hi. Read [定義。見て](https://a.b/c).")).toEqual([
      { slice: "Hi.", spoken: "Hi." },
    ]);

    expect(line.held()).toBe("Read 定義。見て.");
  });

  it("returns nothing and holds nothing for a line of emoji alone", () => {
    const line = createSpeechSentences();
    expect(line.push("✨")).toEqual([]);
    expect(line.flush()).toEqual([]);
    expect(line.held()).toBe("");
  });
});
