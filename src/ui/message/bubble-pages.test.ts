import { describe, expect, it } from "vitest";
import {
  type BubblePageState,
  type BubblePagesFitContext,
  type BubblePagesScheduler,
  createBubblePages,
} from "./bubble-pages";

interface FakeClock extends BubblePagesScheduler {
  advance(ms: number): void;
  pendingCount(): number;
}

function createFakeClock(start = 0): FakeClock {
  let time = start;
  let nextId = 1;
  const timers = new Map<number, { due: number; fn: () => void }>();
  return {
    now: () => time,
    schedule(fn, ms) {
      const id = nextId++;
      timers.set(id, { due: time + Math.max(0, ms), fn });
      return () => {
        timers.delete(id);
      };
    },
    advance(ms) {
      const target = time + ms;
      for (;;) {
        let earliestId: number | null = null;
        let earliestDue = Number.POSITIVE_INFINITY;
        for (const [id, entry] of timers) {
          if (entry.due <= target && entry.due < earliestDue) {
            earliestDue = entry.due;
            earliestId = id;
          }
        }
        if (earliestId === null) break;
        const entry = timers.get(earliestId);
        timers.delete(earliestId);
        time = earliestDue;
        entry?.fn();
      }
      time = target;
    },
    pendingCount: () => timers.size,
  };
}

function budgetFit(
  maxChars: number,
  firstUnclamped = maxChars,
  firstClamped = maxChars,
): (raw: string, ctx: BubblePagesFitContext) => boolean {
  return (raw, { first, clamped }) => {
    const limit = first ? (clamped ? firstClamped : firstUnclamped) : maxChars;
    return raw.length <= limit;
  };
}

describe("createBubblePages", () => {
  it("accumulates sentences on page 1 while they fit and sets allTyped after ended and typed", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(30), scheduler: clock });

    pager.add("Hello.", 0);
    pager.add(" World.", 1);
    expect(pager.state()).toEqual({
      page: 0,
      raw: "Hello. World.",
      quote: true,
      quoteClamped: false,
      hasMore: false,
      scroll: false,
      typed: false,
      allTyped: false,
    });

    pager.typed();
    expect(pager.state().allTyped).toBe(false);

    pager.ended();
    expect(pager.state().allTyped).toBe(true);
  });

  it("turns voiced pages when the shown page's last sentence ends, without waiting for the next page's audio", () => {
    const clock = createFakeClock();
    const seen: string[] = [];
    const pager = createBubblePages({
      fits: budgetFit(16),
      scheduler: clock,
      onChange: (s) => seen.push(`${s.page}:${s.raw}`),
    });

    pager.add("One.", 0);
    pager.add(" Two.", 1);
    pager.add("Three sentence.", 2);
    pager.add("Four sentence.", 3);

    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "One. Two.",
      quote: true,
      hasMore: true,
    });

    // Finishing an earlier sentence on page 0 does not turn the page.
    pager.playback({ sentence: 0, type: "start", durationMs: 500 });
    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state().page).toBe(0);

    // Page 0 turns as soon as sentence 1 ends, even though sentence 2 has no start yet.
    pager.playback({ sentence: 1, type: "start", durationMs: 600 });
    pager.playback({ sentence: 1, type: "end" });
    expect(pager.state()).toMatchObject({
      page: 1,
      raw: "Three sentence.",
      quote: false,
      hasMore: true,
      typed: false,
    });

    // Page 1 turns to the last page when sentence 2 ends.
    pager.playback({ sentence: 2, type: "start", durationMs: 700 });
    pager.playback({ sentence: 2, type: "end" });
    expect(pager.state()).toMatchObject({
      page: 2,
      raw: "Four sentence.",
      quote: false,
      hasMore: false,
    });

    // The last page never turns even after its last sentence ends.
    pager.playback({ sentence: 3, type: "start", durationMs: 700 });
    pager.playback({ sentence: 3, type: "end" });
    pager.ended();
    pager.typed();
    expect(pager.state()).toMatchObject({
      page: 2,
      raw: "Four sentence.",
      hasMore: false,
      allTyped: true,
    });
    expect(seen.at(-1)).toBe("2:Four sentence.");
  });

  it("turns immediately when a new page arrives after the previous page's last sentence already ended", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("First line.", 0);
    pager.playback({ sentence: 0, type: "start", durationMs: 400 });
    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state().page).toBe(0);

    pager.add("Second line.", 1);
    expect(pager.state()).toMatchObject({
      page: 1,
      raw: "Second line.",
      quote: false,
      hasMore: false,
    });
  });

  it("clamps the quote when page 1 overflows and keeps the clamp even if the reply then fits one page", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({
      fits: budgetFit(24, 12, 22),
      scheduler: clock,
    });

    pager.add("Short one.", 0);
    expect(pager.state().quoteClamped).toBe(false);

    // 20 chars overflows unclamped (12) but fits clamped (22).
    pager.add(" Plus ten.", 1);
    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "Short one. Plus ten.",
      quote: true,
      quoteClamped: true,
      hasMore: false,
    });

    pager.ended();
    pager.typed();
    expect(pager.state().quoteClamped).toBe(true);
    expect(pager.state().allTyped).toBe(true);
  });

  it("moves to page 2 when page 1 still overflows after clamping the quote", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({
      fits: budgetFit(24, 10, 16),
      scheduler: clock,
    });

    pager.add("Nine char", 0);
    pager.add(" and ten more.", 1);
    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "Nine char",
      quote: true,
      quoteClamped: true,
      hasMore: true,
    });

    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state()).toMatchObject({
      page: 1,
      raw: " and ten more.",
      quote: false,
      quoteClamped: true,
      hasMore: false,
    });
  });

  it.each([
    [
      "Japanese clause mark",
      "卵と残りご飯があるなら、今夜は炒飯がいちばん早いよ、本当に。",
      16,
      ["卵と残りご飯があるなら、", "今夜は炒飯がいちばん早いよ、", "本当に。"],
    ],
    [
      "English clause mark nearest an even share",
      "Alpha, beta, gamma, delta.",
      18,
      ["Alpha, beta, ", "gamma, delta."],
    ],
    [
      "word start when no clause mark fits",
      "one two three four five six",
      16,
      ["one two three ", "four five six"],
    ],
    [
      "grapheme boundary for an unspaced word with multi-codepoint emoji",
      "👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦",
      26,
      ["👨‍👩‍👧‍👦👨‍👩‍👧‍👦", "👨‍👩‍👧‍👦👨‍👩‍👧‍👦"],
    ],
  ])("splits an oversized sentence at %s", (_label, sentence, budget, expectedPages) => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(budget), scheduler: clock });

    pager.add(sentence);
    pager.ended();

    const pages: string[] = [];
    for (;;) {
      pages.push(pager.state().raw);
      pager.typed();
      if (pager.click() !== "turn") break;
    }
    expect(pages).toEqual(expectedPages);
  });

  it.each([
    [
      "link moved to span start when it overflows",
      "See [the guide](https://a.b/c) and read the rest here.",
      28,
      ["See ", "[the guide](https://a.b/c) ", "and read the rest here."],
    ],
    [
      "link whose URL colon is not a clause mark",
      "See [Docs](https://a.b) then read a lot more words.",
      34,
      ["See [Docs](https://a.b) ", "then read a lot more words."],
    ],
    [
      "emphasis span",
      "Hello **very important words** and more.",
      22,
      ["Hello ", "**very important words**", " and more."],
    ],
    [
      "code span",
      "Run `npm run build` before deploy.",
      18,
      ["Run ", "`npm run build` ", "before deploy."],
    ],
  ])("never cuts inside a Markdown %s", (_label, sentence, budget, expectedPages) => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(budget), scheduler: clock });

    pager.add(sentence);
    pager.ended();

    const pages: string[] = [];
    for (;;) {
      pages.push(pager.state().raw);
      pager.typed();
      if (pager.click() !== "turn") break;
    }
    expect(pages).toEqual(expectedPages);
  });

  it("turns non-final parts of a split sentence at their proportional share of durationMs", () => {
    const clock = createFakeClock(100);
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    // 30 chars split into 10 + 10 + 10 across pages 0, 1, 2; page 3 holds sentence 1.
    pager.add("aaaaaaaaa,bbbbbbbbb,cccccccccc", 0);
    pager.add("Next.", 1);

    expect(pager.state().raw).toBe("aaaaaaaaa,");

    pager.playback({ sentence: 0, type: "start", durationMs: 3000 });

    // Part 1 ends at 10/30 of 3000 ms -> due at t = 1100.
    clock.advance(999);
    expect(pager.state().page).toBe(0);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 1, raw: "bbbbbbbbb," });

    // Part 2 ends at 20/30 of 3000 ms -> due at t = 2100.
    clock.advance(999);
    expect(pager.state().page).toBe(1);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 2, raw: "cccccccccc" });

    // Final part of sentence 0 waits for end, not durationMs.
    clock.advance(5000);
    expect(pager.state().page).toBe(2);

    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state()).toMatchObject({ page: 3, raw: "Next." });
  });

  it("turns past remaining split parts immediately when sentence end arrives early", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("aaaaaaaaa,bbbbbbbbb,cccccccccc", 0);
    pager.add("After.", 1);

    pager.playback({ sentence: 0, type: "start", durationMs: 6000 });
    clock.advance(500);
    expect(pager.state().page).toBe(0);

    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state()).toMatchObject({ page: 3, raw: "After." });
  });

  it("holds unvoiced pages for max(2 s, chars / 8 s) after typed and pauses while pointer is over", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(30), scheduler: clock });

    // Page 0: 10 chars -> floor 2000 ms. Page 1: 24 chars -> 24/8 = 3000 ms. Page 2: last.
    pager.add("Ten chars.");
    pager.add("Twenty four chars here..");
    pager.add("Last page.");
    pager.ended();

    // Does not turn while still typing.
    clock.advance(5000);
    expect(pager.state().page).toBe(0);

    pager.typed();
    clock.advance(1999);
    expect(pager.state().page).toBe(0);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 1, raw: "Twenty four chars here.." });

    // Page 1 needs 3000 ms; pointer enters at 1000 ms, stays 10 s, then leaves.
    pager.typed();
    clock.advance(1000);
    pager.pointer(true);
    clock.advance(10_000);
    expect(pager.state().page).toBe(1);

    pager.pointer(false);
    clock.advance(1999);
    expect(pager.state().page).toBe(1);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 2, raw: "Last page.", hasMore: false });
  });

  it("turns a skipped page by the reading-time hold after typed", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("Skipped.", 0);
    pager.add("Second.", 1);
    pager.typed();

    clock.advance(5000);
    expect(pager.state().page).toBe(0);

    pager.playback({ sentence: 0, type: "skip" });
    clock.advance(1999);
    expect(pager.state().page).toBe(0);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 1, raw: "Second." });
  });

  it("treats unresolved sentences after ended as unvoiced for both hold and click", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("First one.", 0);
    pager.add("Second one.", 1);
    pager.typed();

    // Sentence 0 started playing and never sent end before ended().
    pager.playback({ sentence: 0, type: "start", durationMs: 9000 });
    expect(pager.click()).toBe("none");

    pager.ended();
    clock.advance(1999);
    expect(pager.state().page).toBe(0);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 1, raw: "Second one." });
  });

  it("handles click: completes while typing, blocks while a clip plays, and turns when quiet", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("First.", 0);
    pager.add("Second.", 1);
    pager.add("Third.", 2);

    // While typing, click completes the page.
    expect(pager.click()).toBe("complete");
    expect(pager.state().typed).toBe(true);

    // While a clip is playing (start without end), click does not turn.
    pager.playback({ sentence: 0, type: "start", durationMs: 4000 });
    expect(pager.click()).toBe("none");
    expect(pager.state().page).toBe(0);

    // Once no clip plays (ended / unvoiced), click turns to the next page.
    pager.ended();
    expect(pager.click()).toBe("turn");
    expect(pager.state()).toMatchObject({ page: 1, raw: "Second.", typed: false });

    // Completing then clicking again advances to the last page.
    expect(pager.click()).toBe("complete");
    expect(pager.click()).toBe("turn");
    expect(pager.state()).toMatchObject({ page: 2, raw: "Third.", hasMore: false });

    // Clicking on a typed last page returns none.
    expect(pager.click()).toBe("complete");
    expect(pager.click()).toBe("none");
  });

  it("ignores click on a voiced typed page between clips (previous end, next not started)", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(16), scheduler: clock });

    // Page 0 holds sentences 0 and 1; page 1 holds sentence 2.
    pager.add("One.", 0);
    pager.add(" Two.", 1);
    pager.add("Third sentence.", 2);
    pager.typed();

    // Sentence 0 finished playing and sentence 1 has not started yet: no clip plays, yet page 0 is voiced.
    pager.playback({ sentence: 0, type: "start", durationMs: 400 });
    pager.playback({ sentence: 0, type: "end" });

    expect(pager.click()).toBe("none");
    expect(pager.state().page).toBe(0);
  });

  it("sets allTyped on the last page after deferred ended while keeping earlier voiced pages under voice control", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12), scheduler: clock });

    pager.add("First one.", 0);
    pager.add("Second one.", 1);
    pager.ended({ defer: true });
    pager.typed();

    // Stream ended, but playback is deferred: page 0 stays voiced (no reading hold, click does not turn).
    clock.advance(5000);
    expect(pager.click()).toBe("none");
    expect(pager.state()).toMatchObject({ page: 0, allTyped: false });

    // Voice ends sentence 0 -> turns to the last page; once typed, allTyped is true even before playback finishes.
    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state()).toMatchObject({ page: 1, raw: "Second one.", allTyped: false });
    pager.typed();
    expect(pager.state().allTyped).toBe(true);
  });

  it("switches the filling page to a scroll page on a fenced code block or table while keeping earlier pages", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(16), scheduler: clock });

    pager.add("Page zero.", 0);
    pager.add("Intro line.\n", 1);
    pager.add("```ts\nconst a = 1;\n```\n", 2);
    pager.add("More code notes.", 3);

    // Page 0 stays a normal paged page.
    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "Page zero.",
      scroll: false,
      hasMore: true,
    });

    // Turning to page 1 reveals the scroll page holding sentence 1, the code block, and all later text.
    pager.playback({ sentence: 0, type: "end" });
    expect(pager.state()).toMatchObject({
      page: 1,
      raw: "Intro line.\n```ts\nconst a = 1;\n```\nMore code notes.",
      scroll: true,
      hasMore: false,
    });
  });

  it("turns page 0 itself into a scroll page when a table completes across sentences on page 0", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(24, 12, 24), scheduler: clock });

    pager.add("a | b\n", 0);
    pager.add("- | -\n", 1);
    pager.add("1 | 2\n", 2);

    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "a | b\n- | -\n1 | 2\n",
      quote: true,
      quoteClamped: false,
      scroll: true,
      hasMore: false,
    });
  });

  it("snapshots and restores pager state independently for restoreSpeech", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(12, 8, 12), scheduler: clock });

    pager.add("One line.", 0);
    pager.add("Two line.", 1);
    pager.add("Three line.", 2);
    pager.playback({ sentence: 0, type: "end" });
    pager.typed();

    const snap = pager.snapshot();
    const before: BubblePageState = pager.state();
    expect(before).toMatchObject({
      page: 1,
      raw: "Two line.",
      quote: false,
      quoteClamped: true,
      hasMore: true,
      typed: true,
    });

    // Mutate after snapshot to verify the snapshot is isolated.
    pager.playback({ sentence: 1, type: "end" });
    expect(pager.state().page).toBe(2);

    // Restore onto a fresh pager and continue turning from the restored point.
    const restored = createBubblePages({ fits: budgetFit(12, 8, 12), scheduler: clock });
    restored.restore(snap);
    expect(restored.state()).toEqual(before);

    restored.playback({ sentence: 1, type: "end" });
    expect(restored.state()).toMatchObject({
      page: 2,
      raw: "Three line.",
      hasMore: false,
    });
  });

  it("cancels pending timers on dispose", () => {
    const clock = createFakeClock();
    const changes: BubblePageState[] = [];
    const pager = createBubblePages({
      fits: budgetFit(12),
      scheduler: clock,
      onChange: (s) => changes.push(s),
    });

    pager.add("First.");
    pager.add("Second.");
    pager.typed();
    expect(clock.pendingCount()).toBe(1);

    const countBefore = changes.length;
    pager.dispose();
    expect(clock.pendingCount()).toBe(0);

    clock.advance(10_000);
    expect(pager.state().page).toBe(0);
    expect(changes.length).toBe(countBefore);
  });

  it("re-cuts pages when the fit budget shrinks, keeping the shown sentence and preserving split playback timestamps", () => {
    const clock = createFakeClock(100);
    let budget = 24;
    const pager = createBubblePages({
      fits: (raw) => raw.length <= budget,
      scheduler: clock,
    });

    // At budget 24 (even = 15), the clause mark at 21 is closer than 8, so page 0 takes 21 chars.
    pager.add("aaaaaaa,bbbbbbbbbbbb,ccccccccc", 0);
    pager.add("Next one.", 1);
    expect(pager.state()).toMatchObject({ page: 0, raw: "aaaaaaa,bbbbbbbbbbbb," });

    // Start sentence 0 at t = 100 (duration 3000 ms) and advance to t = 700 (600 ms elapsed).
    pager.playback({ sentence: 0, type: "start", durationMs: 3000 });
    clock.advance(600);
    expect(pager.state().page).toBe(0);

    // Budget shrinks to 14 -> part 0 cuts at 8 ("aaaaaaa,"), due at 100 + 3000 * (8/30) = 900 (200 ms from t = 700).
    budget = 14;
    pager.recut();
    expect(pager.state()).toMatchObject({ page: 0, raw: "aaaaaaa," });

    clock.advance(199);
    expect(pager.state().page).toBe(0);
    clock.advance(1);
    expect(pager.state()).toMatchObject({ page: 1, raw: "bbbbbbbbbbbb," });
  });

  it("keeps the page holding the shown sentence after recut shrinks earlier pages", () => {
    const clock = createFakeClock();
    let budget = 16;
    const pager = createBubblePages({
      fits: (raw) => raw.length <= budget,
      scheduler: clock,
    });

    // At budget 16: page 0 = "First.  Second. " (16, s0+s1), page 1 = "Third.  Fourth. " (16, s2+s3), page 2 = "Fifth." (s4).
    pager.add("First.  ", 0);
    pager.add("Second. ", 1);
    pager.add("Third.  ", 2);
    pager.add("Fourth. ", 3);
    pager.add("Fifth.", 4);

    // Advance onto page 1 (holding s2 and s3), then finish s2 so s3 is the active sentence.
    pager.playback({ sentence: 1, type: "end" });
    expect(pager.state()).toMatchObject({ page: 1, raw: "Third.  Fourth. " });
    pager.playback({ sentence: 2, type: "end" });

    // Shrink budget to 8 -> each sentence gets its own page; s2 ended so shown lands on s3 (page 3).
    budget = 8;
    pager.recut();
    expect(pager.state()).toMatchObject({ page: 3, raw: "Fourth. " });
  });

  it("appends a table delimiter row to the page holding its header row even when it overflows", () => {
    const clock = createFakeClock();
    const pager = createBubblePages({ fits: budgetFit(16), scheduler: clock });

    // Page 0 holds intro + table header (16 chars); delimiter row would overflow onto page 1 if not scroll mode.
    pager.add("Intro.\n", 0);
    pager.add("a | b\n", 1);
    expect(pager.state()).toMatchObject({ page: 0, raw: "Intro.\na | b\n", scroll: false });

    pager.add("- | -\n", 2);
    pager.add("1 | 2\n", 3);
    expect(pager.state()).toMatchObject({
      page: 0,
      raw: "Intro.\na | b\n- | -\n1 | 2\n",
      scroll: true,
      hasMore: false,
    });
  });
});
