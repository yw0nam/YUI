import { describe, expect, it, vi } from "vitest";
import { createLaneQueue } from "./lane-queue";

function setup(cast = ["perlica", "natsume"]) {
  const drawn: string[] = [];
  const draw =
    (name: string) =>
    (...args: unknown[]) =>
      void drawn.push(args.length && typeof args[0] === "string" ? `${name}:${args[0]}` : name);
  const box = {
    beginSpeech: vi.fn(draw("begin")),
    restoreSpeech: vi.fn(draw("restore")),
    pushSpeech: vi.fn(draw("push")),
    speechPlayback: vi.fn((event: { sentence: number; type: string }) => {
      drawn.push(`playback:${event.sentence}:${event.type}`);
    }),
    endSpeech: vi.fn(draw("end")),
    finishSpeech: vi.fn(draw("finish")),
    hideSpeech: vi.fn(draw("hide")),
    quoteUser: vi.fn(draw("quote")),
    quoteSignals: vi.fn(draw("quote-signals")),
    quoteTrigger: vi.fn(draw("quote-trigger")),
    settleQuote: vi.fn(draw("settle-quote")),
    clearQuote: vi.fn(draw("clear-quote")),
  };
  const lanes = createLaneQueue({ box });
  lanes.setCast(cast);
  return { lanes, drawn, box };
}

describe("createLaneQueue", () => {
  it("buffers a second character's overlapping line and replays it once the first is done", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("perlica", { op: "push", text: "Hi." });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("natsume", { op: "push", text: "Yo." });
    lanes.accept("perlica", { op: "end" });
    expect(drawn).toEqual(["begin", "push:Hi.", "end"]);
    expect(lanes.speaker()).toBe("perlica");
    expect(lanes.waiting("natsume")).toBe(true);

    lanes.allShown();

    expect(drawn).toEqual(["begin", "push:Hi.", "end", "begin", "push:Yo."]);
    expect(lanes.speaker()).toBe("natsume");
    expect(lanes.waiting("natsume")).toBe(false);
  });

  it("buffers a waiting character's playback with its line and replays it in order", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("natsume", { op: "push", text: "Yo.", sentence: 0 });
    lanes.accept("natsume", {
      op: "playback",
      event: { sentence: 0, type: "start", durationMs: 900 },
    });
    lanes.accept("natsume", { op: "playback", event: { sentence: 0, type: "end" } });
    lanes.accept("perlica", { op: "end" });

    expect(drawn).toEqual(["begin", "end"]);

    lanes.allShown();

    expect(drawn).toEqual([
      "begin",
      "end",
      "begin",
      "push:Yo.",
      "playback:0:start",
      "playback:0:end",
    ]);
  });

  it("holds the box until the line both ended and showed whole", () => {
    const { lanes } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });

    lanes.allShown();
    expect(lanes.speaker()).toBe("perlica");

    lanes.accept("perlica", { op: "end" });
    expect(lanes.speaker()).toBe("perlica");
    lanes.allShown();
    expect(lanes.speaker()).toBe("natsume");
  });

  it("keeps a deferred line through a click-to-complete until its playback finishes", () => {
    const { lanes } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("perlica", { op: "end", defer: true });

    lanes.allShown();
    expect(lanes.speaker()).toBe("perlica");

    lanes.accept("perlica", { op: "finish" });
    expect(lanes.speaker()).toBe("natsume");
  });

  it.each([
    "settle-quote",
    "clear-quote",
  ] as const)("hands the box on when a %s arrives with no line begun since the quote", (op) => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "quote", quote: { text: "hi", via: "text", images: 0 } });
    lanes.accept("natsume", { op: "begin" });

    lanes.accept("perlica", { op });

    expect(drawn).toEqual(["quote", op, "begin"]);
    expect(lanes.speaker()).toBe("natsume");
  });

  it("hands the box on when the box hides", () => {
    const { lanes } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });

    lanes.boxShown(false);

    expect(lanes.speaker()).toBe("natsume");
  });

  it("keeps the box for a character whose next line begins while it holds the box", () => {
    const { lanes } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("perlica", { op: "end" });
    lanes.accept("perlica", { op: "begin" });

    lanes.allShown();

    expect(lanes.speaker()).toBe("perlica");
  });

  it("drops a quote the box was holding when the next character takes it", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "quote", quote: { text: "hi", via: "text", images: 0 } });
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("perlica", { op: "end" });

    lanes.allShown();

    expect(drawn.slice(-2)).toEqual(["clear-quote", "begin"]);
  });

  it("stopAll drops every line and hides the box", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });

    lanes.stopAll();
    lanes.accept("natsume", { op: "push", text: "late" });

    expect(drawn).toEqual(["begin", "hide"]);
    expect(lanes.speaker()).toBeNull();
    expect(lanes.waiting("natsume")).toBe(false);
  });

  it("drops the line of a character that leaves the cast", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin" });
    lanes.accept("natsume", { op: "begin" });

    lanes.setCast(["perlica"]);
    lanes.accept("perlica", { op: "end" });
    lanes.allShown();

    expect(drawn).toEqual(["begin", "end"]);
    expect(lanes.speaker()).toBeNull();
  });

  it("draws a restore on the speaker's box and drops it once another speaker's line took the box", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin", aside: true, parks: "new" });
    lanes.accept("perlica", { op: "push", text: "Wait." });
    lanes.accept("perlica", { op: "restore" });
    expect(drawn).toEqual(["begin", "push:Wait.", "restore"]);
    expect(lanes.speaker()).toBe("perlica");

    lanes.accept("perlica", { op: "end" });
    lanes.allShown();
    lanes.accept("natsume", { op: "begin", aside: true, parks: "new" });
    lanes.accept("natsume", { op: "push", text: "Yo." });
    lanes.accept("perlica", { op: "restore" });
    expect(drawn).toEqual(["begin", "push:Wait.", "restore", "end", "begin", "push:Yo."]);
  });

  it("keeps the box through a resume line until its restored line finishes", () => {
    const { lanes, drawn } = setup();
    lanes.accept("perlica", { op: "begin", aside: true, parks: "new" });
    lanes.accept("perlica", { op: "push", text: "Wait." });
    lanes.accept("perlica", { op: "end", defer: true });
    lanes.accept("perlica", { op: "begin", aside: true, parks: "keep" });
    lanes.accept("perlica", { op: "push", text: "Where was I?" });
    lanes.accept("perlica", { op: "end", defer: true });
    lanes.accept("perlica", { op: "restore" });
    lanes.accept("natsume", { op: "begin" });
    lanes.accept("natsume", { op: "push", text: "Yo." });

    expect(lanes.speaker()).toBe("perlica");

    lanes.accept("perlica", { op: "end", defer: true });
    lanes.accept("perlica", { op: "finish" });

    expect(lanes.speaker()).toBe("natsume");
    expect(drawn).toEqual([
      "begin",
      "push:Wait.",
      "end",
      "begin",
      "push:Where was I?",
      "end",
      "restore",
      "end",
      "finish",
      "begin",
      "push:Yo.",
    ]);
  });

  it("hands the box on after a break-off's last line finishes with no restore", () => {
    const { lanes } = setup();
    lanes.accept("perlica", { op: "begin", aside: true, parks: "new" });
    lanes.accept("perlica", { op: "push", text: "Wait." });
    lanes.accept("perlica", { op: "end", defer: true });
    lanes.accept("perlica", { op: "begin", aside: true, parks: "keep" });
    lanes.accept("perlica", { op: "push", text: "One more thing." });
    lanes.accept("perlica", { op: "end", defer: true });
    lanes.accept("natsume", { op: "begin" });
    lanes.allShown();

    expect(lanes.speaker()).toBe("perlica");

    lanes.accept("perlica", { op: "finish" });

    expect(lanes.speaker()).toBe("natsume");
  });

  it("tells a subscriber each time the speaker changes", () => {
    const { lanes } = setup();
    const speakers: Array<string | null> = [];
    lanes.onSpeaker((preset) => speakers.push(preset));

    lanes.accept("perlica", { op: "begin" });
    lanes.accept("perlica", { op: "end" });
    lanes.allShown();

    expect(speakers).toEqual(["perlica", null]);
  });
});
