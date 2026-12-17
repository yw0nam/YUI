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
      { slice: "[定義。これは説明](https://a.b/c)を読んで。", spoken: "定義。これは説明を読んで。" },
    ]);
  });
});

describe("createSpeechSentences — the held rest", () => {
  it("reports the spoken text no sentence has closed yet", () => {
    const line = createSpeechSentences();
    expect(line.push("One. Two. tail")).toEqual([
      { slice: "One.", spoken: "One." },
      { slice: " Two.", spoken: "Two." },
    ]);

    expect(line.held()).toBe("tail");
    expect(line.flush()).toEqual([{ slice: " tail", spoken: "tail" }]);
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
