import { describe, expect, it } from "vitest";
import { createSentenceSegmenter } from "./sentence-segmenter";

/** Every sentence the segmenter emits when `text` arrives in `size`-character slices. */
function sentencesFor(text: string, size: number): string[] {
  const segmenter = createSentenceSegmenter();
  const sentences: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    sentences.push(...segmenter.push(text.slice(i, i + size)));
  }
  const rest = segmenter.flush();
  if (rest !== null) sentences.push(rest);
  return sentences;
}

describe("createSentenceSegmenter — hold-back", () => {
  it("holds a sentence until text follows it, so a decimal split across pushes stays whole", () => {
    const segmenter = createSentenceSegmenter();
    expect(segmenter.push("Pi is 3.")).toEqual([]);
    expect(segmenter.push("14 today. Next")).toEqual(["Pi is 3.14 today."]);
    expect(segmenter.flush()).toBe("Next");
  });

  it("holds the last sentence through a space", () => {
    const segmenter = createSentenceSegmenter();
    expect(segmenter.push("Done.")).toEqual([]);
    expect(segmenter.push(" ")).toEqual([]);
    expect(segmenter.peek()).toBe("Done.");
    expect(segmenter.push("Next")).toEqual(["Done."]);
  });

  it("does not release a held sentence on a digit alone", () => {
    const segmenter = createSentenceSegmenter();
    expect(segmenter.push("Done. 5")).toEqual([]);
  });

  it("emits everything up to a newline with nothing pushed after it", () => {
    const segmenter = createSentenceSegmenter();
    expect(segmenter.push("line one\n")).toEqual(["line one"]);
  });

  it("emits the sentence before a newline even when the part after it is punctuation only", () => {
    const segmenter = createSentenceSegmenter();
    expect(segmenter.push("All green. …\n")).toEqual(["All green.", "…"]);
  });
});

describe("createSentenceSegmenter — flush() and peek()", () => {
  it("flush returns the held text and clears it", () => {
    const segmenter = createSentenceSegmenter();
    segmenter.push("Done.");
    expect(segmenter.flush()).toBe("Done.");
    expect(segmenter.flush()).toBeNull();
  });

  it("peek returns the held text without clearing it", () => {
    const segmenter = createSentenceSegmenter();
    segmenter.push("Done.");
    expect(segmenter.peek()).toBe("Done.");
    expect(segmenter.flush()).toBe("Done.");
  });
});

const CASES: Array<[name: string, text: string, sentences: string[]]> = [
  ["en-plain", "Hello there. How are you?", ["Hello there.", "How are you?"]],
  ["en-decimal", "Pi is about 3.14 today.", ["Pi is about 3.14 today."]],
  [
    "en-version",
    "We shipped v1.2.3 yesterday. It works.",
    ["We shipped v1.2.3 yesterday.", "It works."],
  ],
  [
    "en-title",
    "Mr. Smith went to Washington. He stayed.",
    ["Mr. Smith went to Washington.", "He stayed."],
  ],
  ["en-eg", "Use e.g. a pan. Then cook.", ["Use e.g. a pan.", "Then cook."]],
  ["en-ellipsis", "Wait... are you sure? Yes.", ["Wait... are you sure?", "Yes."]],
  ["en-quote", 'She said "Stop." Then she left.', ['She said "Stop."', "Then she left."]],
  [
    "en-url",
    "Open https://example.com/a.b?c=1 now. Done.",
    ["Open https://example.com/a.b?c=1 now.", "Done."],
  ],
  ["en-file", "Edit config.json and run it. OK?", ["Edit config.json and run it.", "OK?"]],
  ["en-money", "It costs $4.50. Cheap!", ["It costs $4.50.", "Cheap!"]],
  ["en-us", "The U.S. economy grew. Good.", ["The U.S. economy grew.", "Good."]],
  ["en-nopunct", "No punctuation at the end", ["No punctuation at the end"]],
  ["en-newline", "First line\nSecond line", ["First line", "Second line"]],
  ["en-list", "1. Heat the pan.\n2. Add oil.", ["1. Heat the pan.", "2. Add oil."]],
  ["en-interrobang", "Really?! Yes!", ["Really?!", "Yes!"]],
  ["en-dr-pm", "I met Dr. Lee at 5 p.m. We talked.", ["I met Dr. Lee at 5 p.m.", "We talked."]],
  ["ja-plain", "おかえり。今日もおつかれさま。", ["おかえり。", "今日もおつかれさま。"]],
  ["ja-quote-inside", "「行くよ。」と彼は言った。", ["「行くよ。」と彼は言った。"]],
  ["ja-interrobang", "えっ！？本当に？", ["えっ！？", "本当に？"]],
  ["ja-leader", "それは……どうかな。", ["それは……どうかな。"]],
  ["ja-version", "バージョン1.2.3を入れたよ。", ["バージョン1.2.3を入れたよ。"]],
  ["ja-decimal", "円周率は3.14だよ。覚えてる？", ["円周率は3.14だよ。", "覚えてる？"]],
  ["ja-double-bang", "すごい！！最高だね。", ["すごい！！", "最高だね。"]],
  ["ja-leader-maru", "そうなんだ…。じゃあ行こう。", ["そうなんだ…。", "じゃあ行こう。"]],
  ["ja-nopunct", "ありがとう♪ また明日ね", ["ありがとう♪ また明日ね"]],
  [
    "ja-url",
    "URLは https://example.com/a.html だよ。見てね。",
    ["URLは https://example.com/a.html だよ。", "見てね。"],
  ],
  ["ja-quote-two", "彼は「うん。わかった。」と答えた。", ["彼は「うん。わかった。」と答えた。"]],
  ["ja-fullwidth-dot", "それでいい．次へ行こう．", ["それでいい．", "次へ行こう．"]],
  [
    "ja-mixed",
    "Tauri 2.0で作ったよ。Rust 1.80が必要。",
    ["Tauri 2.0で作ったよ。", "Rust 1.80が必要。"],
  ],
  ["ja-ok", "OK. じゃあ次。", ["OK.", "じゃあ次。"]],
  ["ko-plain", "어서 와. 오늘도 수고했어.", ["어서 와.", "오늘도 수고했어."]],
  ["ko-decimal", "그건 3.5점이야. 괜찮지?", ["그건 3.5점이야.", "괜찮지?"]],
  ["ko-nospace", "알겠어요.그럼 시작할게요.", ["알겠어요.", "그럼 시작할게요."]],
  ["ko-interrobang", "정말?! 대박이다!", ["정말?!", "대박이다!"]],
  ["ko-ellipsis", "음... 그건 좀 어려운데.", ["음... 그건 좀 어려운데."]],
  ["ko-version", "버전 1.2.3을 설치했어. 확인해 봐.", ["버전 1.2.3을 설치했어.", "확인해 봐."]],
  ["ko-quote", '"가자." 그가 말했다.', ['"가자."', "그가 말했다."]],
  ["ko-nopunct", "오늘은 여기까지 할게요 내일 봐요", ["오늘은 여기까지 할게요 내일 봐요"]],
  ["ko-laugh", "ㅋㅋㅋ 진짜 웃기다ㅋㅋ 그치?", ["ㅋㅋㅋ 진짜 웃기다ㅋㅋ 그치?"]],
  ["list-paren", "1) Heat the pan.\n2) Add oil.", ["1) Heat the pan.", "2) Add oil."]],
  [
    "ja-quote-corner",
    "彼は『うん。わかった。』と答えた。次。",
    ["彼は『うん。わかった。』と答えた。", "次。"],
  ],
  [
    "ja-paren",
    "それは（たぶん。きっと。）正しい。次。",
    ["それは（たぶん。きっと。）正しい。", "次。"],
  ],
  ["ja-interrobang-nospace", "本当？！うん。", ["本当？！", "うん。"]],
  ["newline-hold", "Hi.\nThere", ["Hi.", "There"]],
  ["en-digit-hold", "Done. 5 apples. Next.", ["Done. 5 apples.", "Next."]],
  ["en-newline-punct", "All green. …\n", ["All green.", "…"]],
  ["en-lowercase-continuation", "Use v2. then restart.", ["Use v2. then restart."]],
  ["en-stray-paren", "I'm sad :( Next one. And another.", ["I'm sad :( Next one.", "And another."]],
  ["en-ascii-paren", "Wait (a.k.a. foo. Then bar.", ["Wait (a.k.a. foo.", "Then bar."]],
];

describe("createSentenceSegmenter — the same sentences whatever the chunk size", () => {
  it.each(CASES)("%s", (_name, text, sentences) => {
    expect(sentencesFor(text, Math.max(text.length, 1))).toEqual(sentences);
    expect(sentencesFor(text, 3)).toEqual(sentences);
    expect(sentencesFor(text, 1)).toEqual(sentences);
  });
});
