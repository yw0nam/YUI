// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rawTimes from "./voice/times.json";

function stubBrowser() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false }) as Response),
  );
}

function fixture() {
  document.body.innerHTML =
    '<div id="pet"></div><button id="sound" aria-pressed="false"></button><p id="live"></p>';
}

const bubbleText = () => document.querySelector("#pet .yui-bubble__text")?.textContent ?? "";
const liveText = () => document.getElementById("live")?.textContent ?? "";

beforeEach(() => {
  vi.useFakeTimers();
  stubBrowser();
  fixture();
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

interface FakeSource {
  buffer: AudioBuffer | null;
  onended: (() => void) | null;
  started: boolean;
  stopped: boolean;
  connect(node: unknown): void;
  start(): void;
  stop(): void;
  end(): void;
}

function audioHarness(decodeMs: number, suspended = false) {
  const sources: FakeSource[] = [];
  class FakeContext {
    state = suspended ? "suspended" : "running";
    destination = {};
    createAnalyser() {
      return {
        fftSize: 256,
        connect: (node: unknown) => node,
        disconnect() {},
        getByteTimeDomainData(buffer: Uint8Array) {
          buffer.fill(192);
        },
      };
    }
    createGain() {
      return {
        context: this,
        gain: { value: 1, setTargetAtTime() {} },
        connect: (node: unknown) => node,
      };
    }
    createBufferSource(): FakeSource {
      const source: FakeSource = {
        buffer: null,
        onended: null,
        started: false,
        stopped: false,
        connect() {},
        start() {
          source.started = true;
          sources.push(source);
        },
        stop() {
          source.stopped = true;
          source.onended?.();
        },
        end() {
          source.onended?.();
        },
      };
      return source;
    }
    decodeAudioData(_buffer: ArrayBuffer): Promise<AudioBuffer> {
      return new Promise((resolve) => {
        setTimeout(() => resolve({} as AudioBuffer), decodeMs);
      });
    }
    suspend() {
      this.state = "suspended";
      return Promise.resolve();
    }
    resume() {
      if (!suspended) this.state = "running";
      return Promise.resolve();
    }
  }
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    })),
  );
  return { sources };
}

async function audioVoice(decodeMs: number, suspended = false) {
  const { sources } = audioHarness(decodeMs, suspended);
  const voice = await import("./voice");
  window.dispatchEvent(new Event("pointerdown"));
  voice.preloadSounds();
  return { voice, sources };
}

describe("say", () => {
  it("every shipped line has one recorded time per phrase, rising, the last before its end", async () => {
    const { LINES } = await import("./lines");
    const timings = rawTimes as Record<string, { at: number[]; length: number }>;

    for (const [id, line] of Object.entries(LINES)) {
      const timing = timings[id];
      const at = line.phrases.map((phrase) => phrase.at);
      expect(at).toEqual(timing.at);
      expect(at).toHaveLength(line.phrases.length);
      for (let i = 1; i < at.length; i++) {
        expect(at[i]).toBeGreaterThan(at[i - 1]);
      }
      expect(at[at.length - 1]).toBeLessThan(line.length);
    }
  });

  it("a press before the landing fetches and lets arrive sound, and the landing loads the other sounds once", async () => {
    const { sources } = audioHarness(0);
    const voice = await import("./voice");
    const spy = vi.mocked(fetch);
    voice.openSound();
    expect(spy).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("pointerdown"));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toContain("arrive");
    voice.preloadSounds();
    const urls = spy.mock.calls.map(([url]) => String(url));
    expect(urls).toHaveLength(8);
    expect(urls.filter((url) => url.includes("arrive"))).toHaveLength(1);
    voice.preloadSounds();
    expect(spy).toHaveBeenCalledTimes(8);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);

    const spoken = voice.say("arrive");
    await vi.advanceTimersByTimeAsync(0);
    expect(sources).toHaveLength(1);
    expect(sources[0].started).toBe(true);
    sources[0].end();
    await vi.advanceTimersByTimeAsync(8000);
    await spoken;
  });

  it.each([
    "pointerup",
    "click",
  ])("a %s unlocks sound and fetches arrive as a pointerdown does", async (type) => {
    audioHarness(0);
    await import("./voice");
    const spy = vi.mocked(fetch);

    window.dispatchEvent(new Event(type));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toContain("arrive");
  });

  it("with a suspended sound context the phrases and the line run by the page's clock", async () => {
    const { voice, sources } = await audioVoice(0, true);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);
    const shown: number[] = [];
    let done = false;
    const spoken = voice
      .say("watch", (n) => shown.push(n))
      .then(() => {
        done = true;
      });
    await vi.advanceTimersByTimeAsync(0);
    expect(sources).toHaveLength(0);

    expect(shown).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);
    expect(shown).toEqual([0]);
    await vi.advanceTimersByTimeAsync(2439);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(sources).toHaveLength(0);
    await spoken;
  });

  it("a sound that never ends holds her line at most half a second past its length, and pause stops that clock", async () => {
    const { voice, sources } = await audioVoice(0);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);
    let done = false;
    const spoken = voice.say("watch").then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(sources).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(2499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    const { setPaused } = await import("./shared/pause");
    setPaused(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    setPaused(false);
    await vi.advanceTimersByTimeAsync(249);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(sources[0].stopped).toBe(true);
    await spoken;
  });

  it("stops the aside's source when a story line starts, and only the current line's end clears her mouth", async () => {
    const { voice, sources } = await audioVoice(0);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);

    const cut = voice.aside("pat");
    await vi.advanceTimersByTimeAsync(0);
    expect(sources).toHaveLength(1);
    expect(sources[0].started).toBe(true);

    const line = voice.say("watch");
    await vi.advanceTimersByTimeAsync(0);
    await cut;
    expect(sources).toHaveLength(2);
    expect(sources[0].stopped).toBe(true);
    expect(voice.mouth(0)).toBe(1);

    sources[0].end();
    expect(voice.mouth(0)).toBe(1);
    sources[1].end();
    await vi.advanceTimersByTimeAsync(2500);
    await line;
  });

  it("starts a phrase's callback at its time from the moment the source starts, even when decoding is slow", async () => {
    const { voice, sources } = await audioVoice(500);
    await vi.advanceTimersByTimeAsync(1);
    const shown: number[] = [];
    const line = voice.say("watch", (n) => shown.push(n));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(498);
    expect(sources).toHaveLength(0);
    expect(shown).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(1);
    expect(shown).toEqual([]);

    await vi.advanceTimersByTimeAsync(59);
    expect(shown).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(shown).toEqual([0]);

    sources[0].end();
    await vi.advanceTimersByTimeAsync(2440);
    await line;
  });

  it("shows each phrase when it starts and settles at the line's end", async () => {
    const { say } = await import("./voice");
    const shown: number[] = [];
    let done = false;
    const spoken = say("oh", (n) => shown.push(n)).then(() => {
      done = true;
    });

    expect(shown).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);
    expect(shown).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1700);
    expect(bubbleText()).toContain("not really feeling");
    expect(bubbleText()).not.toContain("oh, hold on,");
    expect(bubbleText()).not.toContain("look good");

    await vi.advanceTimersByTimeAsync(1140);
    expect(bubbleText()).not.toContain("oh, hold on,");
    await vi.advanceTimersByTimeAsync(600);
    expect(shown).toEqual([0, 1]);
    expect(bubbleText()).toContain("oh, hold on,");
    expect(bubbleText()).not.toContain("look good");

    await vi.advanceTimersByTimeAsync(870);
    expect(shown).toEqual([0, 1, 2]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(330);
    await spoken;
    expect(done).toBe(true);
    expect(bubbleText()).toContain("look good");
  });

  it("pausing mid-line holds the rest of her words out of her bubble until the page goes on", async () => {
    const { say } = await import("./voice");
    const { setPaused } = await import("./shared/pause");
    const spoken = say("arrive");

    await vi.advanceTimersByTimeAsync(100);
    setPaused(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(bubbleText()).not.toContain("looks pretty cozy.");

    setPaused(false);
    await vi.advanceTimersByTimeAsync(8500);
    await spoken;
    expect(bubbleText()).toContain("calling this home.");
  });

  it("hush cuts the line still speaking and hides her bubble", async () => {
    const { hush, say } = await import("./voice");
    let done = false;
    const spoken = say("arrive").then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(100);

    hush();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(document.querySelector("#pet .yui-bubble")?.classList.contains("is-visible")).toBe(
      false,
    );
    await spoken;
  });

  it("a story line cuts the aside that is speaking", async () => {
    const { aside, say } = await import("./voice");
    const cut = aside("pat");
    expect(liveText()).toBe(
      "I can't feel that through the screen... go ahead till you're happy, though.",
    );
    let asideDone = false;
    void cut.then(() => {
      asideDone = true;
    });

    const line = say("watch");
    expect(liveText()).toBe("Come on, watch it with me?");
    await vi.advanceTimersByTimeAsync(0);
    expect(asideDone).toBe(true);
    await vi.advanceTimersByTimeAsync(1200);
    expect(bubbleText()).toContain("Come on, watch it with me?");
    expect(bubbleText()).not.toContain("feel");

    await vi.advanceTimersByTimeAsync(2500);
    expect(bubbleText()).not.toContain("happy");
    await line;
  });

  it("an aside speaks once per page and stays quiet while a line speaks", async () => {
    const { aside, say } = await import("./voice");
    const line = say("watch");
    aside("pat");
    expect(liveText()).toBe("Come on, watch it with me?");
    expect(bubbleText()).not.toContain("through the screen");
    await vi.advanceTimersByTimeAsync(2600);
    await line;

    const drag = aside("drag");
    expect(liveText()).toBe("Whoa, don't just drag it like that, I'm still sitting up here.");
    await vi.advanceTimersByTimeAsync(1600);
    expect(bubbleText()).toContain("Whoa, don't just drag it like that,");
    await vi.advanceTimersByTimeAsync(3200);
    await drag;

    document.getElementById("live")!.textContent = "";
    await aside("drag");
    expect(liveText()).toBe("");
  });
});
