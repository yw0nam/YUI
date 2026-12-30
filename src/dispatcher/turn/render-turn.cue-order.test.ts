/**
 * render-turn.cue-order.test.ts — when a silent segment's cue lands once frames queue up.
 *
 * Wires createRenderTurn to a real createSpeechPlayback over the real TTS pipeline — only the
 * synth and the audio sink are controlled — so the cue timing under test is the pipeline's own
 * playback boundary and not an answer a stub defines.
 *
 * A frame no longer interrupts the one before it, so a cue waiting on the queue survives the next
 * frame. The boundary that releases it is the one of the speech queued when the cue arrived: a
 * trailing cue lands after its own frame's speech, a leading one after the speech already queued.
 * That is the ordering this file pins down.
 */

import { describe, expect, it, vi } from "vitest";
import type { ControlEnvelope } from "../../contract";
import type { RenderFrame } from "../../io/chat/websocket/websocket-frames";
import type { AudioSink } from "../../io/voice/tts/audio-player";
import { createSpeechPlayback } from "../../io/voice/tts/speech-playback";
import type { TtsSynth } from "../../io/voice/tts/tts-synth";
import { makeLogger } from "../test-helpers";
import { createRenderTurn } from "./render-turn";
import type { TurnOutput } from "./turn-output";
import { createWebSocketTurns } from "./websocket-turn";

/** A synth the test releases one sentence at a time, in whichever order it likes. */
function controlledSynth() {
  const inputs: string[] = [];
  const releases: Array<() => void> = [];
  const synth: TtsSynth = (input) => {
    const index = inputs.length;
    inputs.push(input);
    return new Promise<ArrayBuffer>((resolve) => {
      releases.push(() => resolve(new Uint8Array([index]).buffer));
    });
  };
  return { synth, inputs, deliver: (index: number) => releases[index]!() };
}

function setup() {
  const order: string[] = [];
  const directives: ControlEnvelope[] = [];
  const synth = controlledSynth();
  const sink: AudioSink = {
    play: async (wav) => {
      order.push(`play:${new Uint8Array(wav)[0]}`);
    },
    stop: () => {},
  };

  const speechPlayback = createSpeechPlayback({
    renderer: {
      setMouthOpen: () => {},
      stopMouth: () => {},
      showFace: (signal) => {
        directives.push({ speech_text: "", emotion: { id: signal.id } });
        order.push(`cue:${signal.id}`);
        return { release: () => {}, releaseAfterHold: () => {} };
      },
      showFaceIfResting: () => null,
      playMotion: (motion) => {
        if (motion) {
          directives.push({ speech_text: "", motion: { id: motion.id } });
          order.push(`cue:${motion.id}`);
        }
        return null;
      },
    },
    surfaces: {
      beginSpeech: () => {},
      pushSpeech: () => {},
      endSpeech: () => {},
      finishSpeech: () => {},
      restoreSpeech: () => {},
      speechPlayback: () => {},
    },
    // Both sentences reach the synth at once, so the test alone decides which is ready first.
    pipeline: { synth: synth.synth, sink, maxInflight: () => 5 },
  });

  const turnOutput: TurnOutput = {
    interrupt: () => speechPlayback.interrupt(),
    hasFiller: () => false,
    waitingStart: () => {},
    waitingEnd: () => {},
    thinkingStart: () => {},
    thinkingEnd: () => {},
    delta: (text, identity) => speechPlayback.onSpeechDelta(text, identity),
    speak: (text, identity) => speechPlayback.onSpeech(text, identity),
    end: () => speechPlayback.onSpeechEnd(),
    abort: () => speechPlayback.abort(),
    cue: (args) => speechPlayback.setCue(args),
    cueWithSpeech: (args) => speechPlayback.setCue(args, { withSpeech: true }),
    silentCue: (args) => speechPlayback.silentCue(args),
    toolStatus: () => {},
    activity: () => {},
    releaseMute: () => speechPlayback.releaseMute(),
    hasOutstandingSpeech: () => speechPlayback.hasOutstandingSpeech(),
    onQueueDrained: (callback) => speechPlayback.onQueueDrained(callback),
  };

  const renderTurn = createRenderTurn({
    turnOutput,
    webSocketTurns: createWebSocketTurns(),
    logger: makeLogger(),
  });

  return { order, directives, renderTurn, deliver: synth.deliver, inputs: synth.inputs };
}

function frame(segments: RenderFrame["segments"], turnId: string): RenderFrame {
  return { type: "render", turn_id: turnId, source: "hermes", segments };
}

describe("render_turn — a cue waiting behind queued speech", () => {
  it("fires each frame's trailing cue after its own frame's speech, even while B is still being synthesised", async () => {
    const { order, directives, renderTurn, deliver, inputs } = setup();

    renderTurn.render(
      frame([{ speech: "Here." }, { cues: [{ emotion_id: "sad" }], speech: "[SILENT]" }], "a"),
    );
    renderTurn.render(
      frame([{ speech: "Bye." }, { cues: [{ emotion_id: "happy" }], speech: "[SILENT]" }], "b"),
    );

    expect(inputs).toEqual(["Here.", "Bye."]);
    // Nothing applies while the queued speech still owes audio.
    expect(directives).toEqual([]);

    // A's sentence is ready first; B's is still being synthesised when A's boundary is reached.
    deliver(0);
    await vi.waitFor(() => expect(order).toContain("cue:sad"));
    deliver(1);
    await vi.waitFor(() => expect(order).toContain("cue:happy"));

    expect(order).toEqual(["play:0", "cue:sad", "play:1", "cue:happy"]);
  });

  it("fires each frame's trailing cue after its own frame's speech when B's sentence is ready first", async () => {
    const { order, directives, renderTurn, deliver } = setup();

    renderTurn.render(
      frame([{ speech: "Here." }, { cues: [{ emotion_id: "sad" }], speech: "[SILENT]" }], "a"),
    );
    renderTurn.render(
      frame([{ speech: "Bye." }, { cues: [{ emotion_id: "happy" }], speech: "[SILENT]" }], "b"),
    );

    // B's sentence is already ready; A's cue lands as A's audio ends, B's only once B has spoken.
    deliver(1);
    deliver(0);
    await vi.waitFor(() => expect(order).toContain("cue:happy"));

    expect(order).toEqual(["play:0", "cue:sad", "play:1", "cue:happy"]);
    expect(directives).toEqual([
      { speech_text: "", emotion: { id: "sad" } },
      { speech_text: "", emotion: { id: "happy" } },
    ]);
  });

  it("makes a leading silent cue wait for the speech an earlier frame already queued", async () => {
    const { order, directives, renderTurn, deliver } = setup();

    renderTurn.render(frame([{ speech: "Here." }], "a"));
    renderTurn.render(
      frame([{ cues: [{ emotion_id: "happy" }], speech: "[SILENT]" }, { speech: "Bye." }], "b"),
    );

    expect(directives).toEqual([]);

    deliver(0);
    await vi.waitFor(() => expect(order).toContain("cue:happy"));

    expect(order).toEqual(["play:0", "cue:happy"]);
  });
});
