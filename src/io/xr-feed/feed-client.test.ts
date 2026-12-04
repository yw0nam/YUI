import { describe, expect, it } from "vitest";
import { connectViewerFeed, type FeedSink } from "./feed-client";

const sources: FakeEventSource[] = [];

class FakeEventSource {
  readonly listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  readonly url: string;
  closed = false;

  constructor(url: string) {
    this.url = url;
    sources.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  close(): void {
    this.closed = true;
  }

  emitMessage(data: string): void {
    for (const listener of this.listeners.get("message") ?? []) {
      listener({ data } as MessageEvent);
    }
  }
}

function recordingSink(): { sink: FeedSink; calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    sink: {
      directive: (envelope) => calls.push(["directive", envelope]),
      emotion: (signal) => calls.push(["emotion", signal]),
      easeNeutral: (durationMs) => calls.push(["ease_neutral", durationMs]),
      motion: (signal) => calls.push(["motion", signal]),
      releaseKept: () => calls.push(["release_kept"]),
      mouth: (value) => calls.push(["mouth", value]),
      mouthStop: () => calls.push(["mouth_stop"]),
    },
  };
}

describe("connectViewerFeed", () => {
  it("delivers frames and drops desktop-window motions", () => {
    sources.length = 0;
    const { sink, calls } = recordingSink();
    const warnings: string[] = [];
    const log = {
      warn: (event: string) => warnings.push(event),
      debug: () => {},
    };
    connectViewerFeed({
      url: "/viewer/feed",
      EventSourceCtor: FakeEventSource as unknown as typeof EventSource,
      sink,
      log,
    });
    const source = sources[0];
    source?.emitMessage(JSON.stringify({ kind: "mouth", value: 0.4 }));
    source?.emitMessage(JSON.stringify({ kind: "motion", signal: { id: "walk" } }));
    source?.emitMessage(JSON.stringify({ kind: "motion", signal: { id: "happy" } }));
    source?.emitMessage(
      JSON.stringify({
        kind: "directive",
        envelope: { speech_text: "", emotion: { id: "joy" }, motion: { id: "climb_up" } },
      }),
    );
    source?.emitMessage("not json");

    expect(calls).toEqual([
      ["mouth", 0.4],
      ["motion", { id: "happy" }],
      ["directive", { speech_text: "", emotion: { id: "joy" } }],
    ]);
    expect(warnings).toEqual(["viewer_feed_bad_frame"]);
  });
});
