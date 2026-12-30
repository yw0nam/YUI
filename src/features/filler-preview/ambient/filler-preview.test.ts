/** Tests for the settings Try preview: what she says, why nothing sounded, and how a stop or a new try ends it. */

import { describe, expect, it, vi } from "vitest";
import type { EmotionId, OutputState } from "../../../contract";
import type { FaceLease } from "../../../renderer";
import { createFillerPreview } from "./filler-preview";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type LineResult = "played" | "silent" | "failed" | "cut";

function setup(
  over: {
    away?: boolean;
    free?: boolean;
    voiceEnabled?: boolean;
    status?: OutputState["voice"];
    voices?: Partial<Record<EmotionId, Record<string, unknown>>>;
    faceAvailable?: boolean;
  } = {},
) {
  const events: string[] = [];
  const answers: unknown[] = [];
  const lines: Array<{
    text: string;
    opts: { voice?: Record<string, unknown>; face?: EmotionId; written?: boolean } | undefined;
    done: ReturnType<typeof deferred<LineResult>>;
  }> = [];
  const reconnects: Array<ReturnType<typeof deferred<boolean>>> = [];
  let away = over.away ?? false;
  let free = over.free ?? true;
  let voiceEnabled = over.voiceEnabled ?? true;
  const status = over.status ?? "on";
  const voices = over.voices ?? {};
  const faceAvailable = over.faceAvailable ?? true;
  const subscribers = new Set<() => void>();

  const preview = createFillerPreview({
    speech: {
      startAside(text, opts) {
        const written = opts?.written === true;
        events.push(written ? `say:${text}:written` : `say:${text}`);
        const done = deferred<LineResult>();
        if (written) done.resolve("silent");
        lines.push({ text, opts, done });
        return {
          done: done.promise,
          cancel() {
            events.push(`cancel:${text}`);
          },
        };
      },
    },
    voice: {
      voiceForEmotion: (emotion) => voices[emotion],
      voiceStatus: () => status,
      reconnectTts() {
        events.push("reconnect");
        const next = deferred<boolean>();
        reconnects.push(next);
        return next.promise;
      },
    },
    voiceOutput: {
      get: () => ({ enabled: voiceEnabled }),
      subscribe(cb) {
        subscribers.add(cb);
        return () => subscribers.delete(cb);
      },
    },
    isAway: () => away,
    availability: { isConversationFree: () => free },
    renderer: {
      showFaceIfResting(signal) {
        if (!faceAvailable) return null;
        events.push(`show:${signal.id}`);
        const lease: FaceLease = {
          release: () => {
            events.push(`release:${signal.id}`);
          },
          releaseAfterHold: () => {
            events.push(`hold:${signal.id}`);
          },
        };
        return lease;
      },
    },
    onEnded: (ended) => {
      answers.push(ended);
      events.push(
        `end:${ended.id}:${ended.result}${ended.noVoiceDirection ? ":noVoiceDirection" : ""}`,
      );
    },
    onReceived: (id) => {
      events.push(`received:${id}`);
    },
  });

  return {
    preview,
    events,
    answers,
    lines,
    reconnects,
    setFree: (next: boolean) => {
      free = next;
    },
    setAway: (next: boolean) => {
      away = next;
    },
    setVoiceEnabled: (next: boolean) => {
      voiceEnabled = next;
      for (const cb of [...subscribers]) cb();
    },
  };
}

describe("createFillerPreview", () => {
  it("ends the line a new request interrupts and waits for it to leave before speaking", async () => {
    const h = setup({ voices: { happy: { style: "warm" } } });
    h.preview.request({ id: "a", text: "First.", emotion: "happy", voiceOn: true });
    expect(h.events).toEqual(["received:a", "say:First."]);

    h.setFree(false);
    h.preview.request({ id: "b", text: "Second.", emotion: "happy", voiceOn: true });
    expect(h.events).toEqual([
      "received:a",
      "say:First.",
      "received:b",
      "cancel:First.",
      "end:a:cut",
    ]);

    h.setFree(true);
    h.lines[0].done.resolve("cut");
    await settle();
    h.lines[1].done.resolve("played");
    await settle();

    expect(h.lines.map((line) => line.opts)).toEqual([
      { voice: { style: "warm" }, face: "happy" },
      { voice: { style: "warm" }, face: "happy" },
    ]);
    expect(h.events).toEqual([
      "received:a",
      "say:First.",
      "received:b",
      "cancel:First.",
      "end:a:cut",
      "say:Second.",
      "end:b:spoken",
    ]);
  });

  it("sends a receipt before anything else, also when the answer is busy or away", async () => {
    const h = setup({ free: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();
    h.setFree(true);
    h.setAway(true);
    h.preview.request({ id: "b", text: "Line.", emotion: null, voiceOn: true });
    await settle();

    expect(h.events).toEqual(["received:a", "end:a:busy", "received:b", "end:b:away"]);
  });

  it("answers busy when a turn or speech is in progress", async () => {
    const h = setup({ free: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();

    expect(h.events).toEqual(["received:a", "end:a:busy"]);
  });

  it("answers away before busy when she is away", async () => {
    const h = setup({ away: true, free: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();

    expect(h.events).toEqual(["received:a", "end:a:away"]);
  });

  it("answers unreachable when reconnect fails, then speaks when it works", async () => {
    const h = setup();
    h.preview.request({
      id: "a",
      text: "Line.",
      emotion: null,
      voiceOn: true,
      reconnect: true,
    });
    expect(h.events).toEqual(["received:a", "reconnect"]);
    h.reconnects[0].resolve(false);
    await settle();
    expect(h.events).toEqual(["received:a", "reconnect", "end:a:unreachable"]);

    h.preview.request({
      id: "b",
      text: "Line.",
      emotion: null,
      voiceOn: true,
      reconnect: true,
    });
    h.reconnects[1].resolve(true);
    await settle();
    h.lines[0].done.resolve("played");
    await settle();

    expect(h.events).toEqual([
      "received:a",
      "reconnect",
      "end:a:unreachable",
      "received:b",
      "reconnect",
      "say:Line.",
      "end:b:spoken",
    ]);
  });

  it("starts nothing when stopped during a reconnect", async () => {
    const h = setup();
    h.preview.request({
      id: "a",
      text: "Line.",
      emotion: null,
      voiceOn: true,
      reconnect: true,
    });
    h.preview.stop("a");
    await settle();
    expect(h.events).toEqual(["received:a", "reconnect", "end:a:cut"]);

    h.reconnects[0].resolve(true);
    await settle();

    expect(h.events).toEqual(["received:a", "reconnect", "end:a:cut"]);
    expect(h.lines).toEqual([]);
  });

  it("waits for the voice switch to arrive before speaking", async () => {
    const h = setup({ voiceEnabled: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();
    expect(h.events).toEqual(["received:a"]);

    h.setVoiceEnabled(true);
    await settle();
    h.lines[0].done.resolve("played");
    await settle();

    expect(h.events).toEqual(["received:a", "say:Line.", "end:a:spoken"]);
  });

  it("keeps a line silent and answers off while a Focus holds her voice", async () => {
    const h = setup({ voiceEnabled: false });
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: false });
    await settle();

    expect(h.lines[0].opts).toEqual({ voice: undefined, face: "happy", written: true });
    expect(h.events).toEqual([
      "received:a",
      "say:Line.:written",
      "show:happy",
      "hold:happy",
      "end:a:off",
    ]);
  });

  it("answers unreachable, shows her face with the silent hold, and stop gives it back", async () => {
    const h = setup({ status: "unreachable" });
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
    h.lines[0].done.resolve("silent");
    await settle();

    expect(h.events).toEqual([
      "received:a",
      "say:Line.",
      "show:happy",
      "hold:happy",
      "end:a:unreachable",
    ]);
    h.preview.stop("a");
    expect(h.events).toEqual([
      "received:a",
      "say:Line.",
      "show:happy",
      "hold:happy",
      "end:a:unreachable",
      "release:happy",
    ]);
  });

  it("answers spoken without a voice direction when her provider has none for the emotion", async () => {
    const h = setup();
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
    expect(h.lines[0].opts).toEqual({ voice: undefined, face: "happy" });
    h.lines[0].done.resolve("played");
    await settle();

    expect(h.events).toEqual(["received:a", "say:Line.", "end:a:spoken:noVoiceDirection"]);
  });

  it("answers failed when the server is reachable but the line could not be said", async () => {
    const h = setup();
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
    h.lines[0].done.resolve("failed");
    await settle();

    expect(h.events).toEqual([
      "received:a",
      "say:Line.",
      "show:happy",
      "hold:happy",
      "end:a:failed",
    ]);
  });

  it("waits at most 1000 ms for a missing voice setting, then speaks written only and answers off", async () => {
    vi.useFakeTimers();
    try {
      const h = setup({ voiceEnabled: false });
      h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
      await vi.advanceTimersByTimeAsync(999);
      expect(h.events).toEqual(["received:a"]);

      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(h.events).toEqual([
        "received:a",
        "say:Line.:written",
        "show:happy",
        "hold:happy",
        "end:a:off",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
