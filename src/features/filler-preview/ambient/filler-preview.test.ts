/** Tests for the settings Try preview: what she says, why nothing sounded, and how a stop or a new try ends it. */

import { describe, expect, it } from "vitest";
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
  const away = over.away ?? false;
  let free = over.free ?? true;
  let voiceEnabled = over.voiceEnabled ?? true;
  const status = over.status ?? "on";
  const voices = over.voices ?? {};
  const faceAvailable = over.faceAvailable ?? true;
  const subscribers = new Set<() => void>();

  const preview = createFillerPreview({
    speech: {
      sayLine(text, opts) {
        const written = opts?.written === true;
        events.push(written ? `say:${text}:written` : `say:${text}`);
        const done = deferred<LineResult>();
        if (written) done.resolve("silent");
        lines.push({ text, opts, done });
        return {
          done: done.promise,
          cancel() {
            events.push(`cancel:${text}`);
            done.resolve("cut");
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
      events.push(`end:${ended.id}:${ended.result}${ended.plain ? ":plain" : ""}`);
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
    setVoiceEnabled: (next: boolean) => {
      voiceEnabled = next;
      for (const cb of [...subscribers]) cb();
    },
  };
}

describe("createFillerPreview", () => {
  it("ends the line a new request interrupts and answers cut", async () => {
    const h = setup({ voices: { happy: { style: "warm" } } });
    h.preview.request({ id: "a", text: "First.", emotion: "happy", voiceOn: true });
    expect(h.events).toEqual(["say:First."]);

    h.preview.request({ id: "b", text: "Second.", emotion: "happy", voiceOn: true });
    h.lines[1].done.resolve("played");
    await settle();

    expect(h.lines.map((line) => line.opts)).toEqual([
      { voice: { style: "warm" }, face: "happy" },
      { voice: { style: "warm" }, face: "happy" },
    ]);
    expect(h.events).toEqual([
      "say:First.",
      "cancel:First.",
      "end:a:cut",
      "say:Second.",
      "end:b:spoken",
    ]);
  });

  it("answers busy when a turn or speech is in progress", async () => {
    const h = setup({ free: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();

    expect(h.events).toEqual(["end:a:busy"]);
  });

  it("answers away before busy when she is away", async () => {
    const h = setup({ away: true, free: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();

    expect(h.events).toEqual(["end:a:away"]);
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
    expect(h.events).toEqual(["reconnect"]);
    h.reconnects[0].resolve(false);
    await settle();
    expect(h.events).toEqual(["reconnect", "end:a:unreachable"]);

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
      "reconnect",
      "end:a:unreachable",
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
    expect(h.events).toEqual(["reconnect", "end:a:cut"]);

    h.reconnects[0].resolve(true);
    await settle();

    expect(h.events).toEqual(["reconnect", "end:a:cut"]);
    expect(h.lines).toEqual([]);
  });

  it("waits for the voice switch to arrive before speaking", async () => {
    const h = setup({ voiceEnabled: false });
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await settle();
    expect(h.events).toEqual([]);

    h.setVoiceEnabled(true);
    await settle();
    h.lines[0].done.resolve("played");
    await settle();

    expect(h.events).toEqual(["say:Line.", "end:a:spoken"]);
  });

  it("keeps a line silent and answers off while a Focus holds her voice", async () => {
    const h = setup({ voiceEnabled: false });
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: false });
    await settle();

    expect(h.lines[0].opts).toEqual({ voice: undefined, face: "happy", written: true });
    expect(h.events).toEqual(["say:Line.:written", "show:happy", "hold:happy", "end:a:off"]);
  });

  it("answers unreachable, shows her face with the silent hold, and stop gives it back", async () => {
    const h = setup({ status: "unreachable" });
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
    h.lines[0].done.resolve("silent");
    await settle();

    expect(h.events).toEqual(["say:Line.", "show:happy", "hold:happy", "end:a:unreachable"]);
    h.preview.stop("a");
    expect(h.events).toEqual([
      "say:Line.",
      "show:happy",
      "hold:happy",
      "end:a:unreachable",
      "release:happy",
    ]);
  });

  it("answers spoken plain when her provider has no voice for the emotion", async () => {
    const h = setup();
    h.preview.request({ id: "a", text: "Line.", emotion: "happy", voiceOn: true });
    expect(h.lines[0].opts).toEqual({ voice: undefined, face: "happy" });
    h.lines[0].done.resolve("played");
    await settle();

    expect(h.events).toEqual(["say:Line.", "end:a:spoken:plain"]);
  });
});
