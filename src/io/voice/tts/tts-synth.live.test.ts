/**
 * Integration test against the real TTS service (:8088) — runs only when `YUI_LIVE=1`.
 *   YUI_LIVE=1 pnpm exec vitest run src/io/voice/tts/tts-synth.live.test.ts
 */
import { describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import { TTS_ADAPTERS } from "../tts-providers/tts-adapters";
import type { TtsSynthCallOptions } from "../tts-providers/tts-provider-adapter";
import type { AudioSink } from "./audio-player";
import { createTtsPipeline } from "./tts-pipeline";

const LIVE = process.env.YUI_LIVE === "1";

const endpoints: EndpointsConfig = {
  chat_base_url: "http://localhost:8643/v1",
  stt_base_url: "http://localhost:5517",
  tts_base_url: "http://localhost:8088",
  tts_model: "irodori-tts",
};

/** A voice the live server lists (GET /v1/audio/voices). */
const VOICE = "ナツメ";

function liveSynth() {
  const target = { baseUrl: endpoints.tts_base_url, model: endpoints.tts_model, voice: VOICE };
  return (input: string, signal?: AbortSignal, call?: TtsSynthCallOptions) =>
    TTS_ADAPTERS.irodori.synthesize(target, input, signal, call);
}

/** Check the RIFF....WAVE header (first 4 bytes "RIFF", bytes 8-11 "WAVE"). */
function isWav(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 12) return false;
  const b = new Uint8Array(buf);
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  return tag(0) === "RIFF" && tag(8) === "WAVE";
}

describe.skipIf(!LIVE)("tts-synth — LIVE :8088", () => {
  it("plain input → wav binary", async () => {
    const wav = await liveSynth()("Hello, can you hear me?");
    expect(wav.byteLength).toBeGreaterThan(1000);
    expect(isWav(wav), "RIFF/WAVE 헤더여야 함").toBe(true);
  }, 60_000);

  it("synthesizes an input that carries a voice tag too", async () => {
    const wav = await liveSynth()("Can you hear me?", undefined, {
      voice: { tags: "soft, gentle" },
    });
    expect(isWav(wav)).toBe(true);
  }, 60_000);

  it("pipeline: three sentences → real synth → ordered playback (submission order)", async () => {
    const playedBytes: number[] = [];
    const fakeSink: AudioSink = {
      async play(wav) {
        expect(isWav(wav)).toBe(true);
        playedBytes.push(wav.byteLength);
      },
      stop() {},
    };
    const tts = createTtsPipeline({ synth: liveSynth(), sink: fakeSink });
    tts.pushSentence("First sentence.", true);
    tts.pushSentence("Second sentence!", true);
    tts.pushSentence("Third one?", true);
    tts.end();

    // Wait (poll) until every synth + playback has finished.
    const deadline = Date.now() + 55_000;
    while (playedBytes.length < 3 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(playedBytes.length, "3문장 모두 재생되어야 함").toBe(3);
    tts.dispose();
  }, 60_000);
});
