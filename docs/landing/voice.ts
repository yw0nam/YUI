import { createSurfaces } from "../../src/ui/surfaces/surfaces";
import { wait } from "./shared/clock";
import { $, announce, reduced, show } from "./shared/dom";
import { isPaused, onPause } from "./shared/pause";
import closingUrl from "./voice/closing.mp3?url";

const LIPSYNC_GAIN = 6;
const LETTERS_PER_MS = 1 / 40;
/** How long the finished line stands before the last card. */
const FINISHED_LINE_MS = 750;

const bubble = createSurfaces({
  mount: $("pet"),
  tool: { showTool() {}, finishTool() {}, hideTool() {} },
  namePlate: true,
});
bubble.plate.setName("Yui");
bubble.leanTail("left");

const recording = fetch(closingUrl)
  .then((r) => (r.ok ? r.arrayBuffer() : null))
  .catch(() => null);
let audio: { context: AudioContext; analyser: AnalyserNode } | null = null;
onPause((paused) => {
  if (!audio) return;
  if (paused) void audio.context.suspend();
  else void audio.context.resume();
});
/** A browser lets a page make sound only from a press or a key. */
function unlock() {
  if (!audio) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(context.destination);
    audio = { context, analyser };
    if (isPaused()) void context.suspend();
  }
  if (!isPaused() && audio.context.state === "suspended") void audio.context.resume();
}
addEventListener("pointerdown", unlock, { capture: true });
addEventListener("keydown", unlock, { capture: true });

const button = $("sound");
let muted = false;
button.addEventListener("click", () => {
  muted = !muted;
  button.setAttribute("aria-pressed", String(muted));
  volume?.gain.setTargetAtTime(muted ? 0 : 1, volume.context.currentTime, 0.02);
});
let volume: GainNode | null = null;
let samples: Uint8Array<ArrayBuffer> | null = null;
let written = false;

/** How far her mouth is open now, 0 to 1. */
export function mouth(now: number) {
  if (samples && audio) {
    audio.analyser.getByteTimeDomainData(samples);
    const sum = samples.reduce((acc, v) => acc + ((v - 128) / 128) ** 2, 0);
    return Math.min(1, Math.sqrt(sum / samples.length) * LIPSYNC_GAIN);
  }
  return written ? 0.15 + 0.45 * Math.abs(Math.sin(now / 85) * Math.sin(now / 53)) : 0;
}

async function speak(bytes: ArrayBuffer, { context, analyser }: NonNullable<typeof audio>) {
  const source = context.createBufferSource();
  source.buffer = await context.decodeAudioData(bytes.slice(0));
  volume = context.createGain();
  source.connect(analyser);
  analyser.disconnect();
  analyser.connect(volume).connect(context.destination);
  samples = new Uint8Array(analyser.fftSize);
  await new Promise<void>((done) => {
    source.onended = () => done();
    source.start();
  });
  samples = null;
}

/** Shows her own face on the bubble's name plate. */
export const showFace = (portrait: string | null | undefined) =>
  bubble.plate.setFace({ id: "yui", name: "Yui", ...(portrait && { portrait }) });

export const showSound = () => show(button, true);

/** Says the line in her bubble, aloud when the page may make sound. */
export async function say(line: string) {
  const bytes = await recording,
    aloud = !muted && audio && bytes ? speak(bytes, audio) : null;
  announce(line);
  written = !aloud;
  bubble.beginSpeech();
  for (const word of line.match(/\S+\s*/g) ?? []) {
    bubble.pushSpeech(word);
    await wait(reduced ? 0 : word.length / LETTERS_PER_MS);
  }
  bubble.endSpeech({ defer: true });
  await (aloud ?? wait(reduced ? line.length / LETTERS_PER_MS : FINISHED_LINE_MS));
  written = false;
  bubble.finishSpeech();
}
