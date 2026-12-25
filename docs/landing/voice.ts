import { createSurfaces } from "../../src/ui/surfaces/surfaces";
import { type AsideId, LINES, type Line, type LineId } from "./lines";
import { cloudLean } from "./scene/layout";
import { wait } from "./shared/clock";
import { $, announce, show } from "./shared/dom";
import { isPaused, onPause } from "./shared/pause";

const LIPSYNC_GAIN = 6;

const bubble = createSurfaces({
  mount: $("pet"),
  tool: { showTool() {}, finishTool() {}, hideTool() {} },
  namePlate: true,
});
bubble.plate.setName("Yui");

let audio: { context: AudioContext; analyser: AnalyserNode } | null = null;
let volume: GainNode | null = null;
let samples: Uint8Array<ArrayBuffer> | null = null;
let written = false;
let muted = false;
const spoken = new Set<AsideId>();
const recordings = new Map<string, Promise<ArrayBuffer | null>>();
const loadedBytes = new Map<string, ArrayBuffer | null>();

const button = $<HTMLButtonElement>("sound");
button?.addEventListener("click", () => {
  muted = !muted;
  button.setAttribute("aria-pressed", String(muted));
  volume?.gain.setTargetAtTime(muted ? 0 : 1, volume.context.currentTime, 0.02);
});

onPause((paused) => {
  if (!audio) return;
  if (paused) void audio.context.suspend();
  else void audio.context.resume();
});

/** A browser lets a page make sound only from a press or a key. */
function unlock(): void {
  if (typeof AudioContext === "undefined") return;
  if (!audio) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(context.destination);
    audio = { context, analyser };
    if (isPaused()) void context.suspend();
  }
  if (!isPaused() && audio.context.state === "suspended") void audio.context.resume();
  if (landed) void recording(LINES.arrive.sound);
}
addEventListener("pointerdown", unlock, { capture: true });
addEventListener("keydown", unlock, { capture: true });

function recording(url: string): Promise<ArrayBuffer | null> {
  let loaded = recordings.get(url);
  if (!loaded) {
    loaded = fetch(url)
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null)
      .then((buffer) => {
        loadedBytes.set(url, buffer);
        return buffer;
      });
    recordings.set(url, loaded);
  }
  return loaded;
}

async function playSound(buffer: ArrayBuffer, { context, analyser }: NonNullable<typeof audio>) {
  try {
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(buffer.slice(0));
    volume = context.createGain();
    volume.gain.value = muted ? 0 : 1;
    source.connect(analyser);
    analyser.disconnect();
    analyser.connect(volume).connect(context.destination);
    samples = new Uint8Array(analyser.fftSize);
    await new Promise<void>((done) => {
      source.onended = () => {
        samples = null;
        done();
      };
      source.start();
    });
  } catch {
    samples = null;
  }
}

/** How far her mouth is open now, 0 to 1. */
export function mouth(now: number) {
  if (samples && audio) {
    audio.analyser.getByteTimeDomainData(samples);
    const sum = samples.reduce((acc, v) => acc + ((v - 128) / 128) ** 2, 0);
    return Math.min(1, Math.sqrt(sum / samples.length) * LIPSYNC_GAIN);
  }
  return written ? 0.15 + 0.45 * Math.abs(Math.sin(now / 85) * Math.sin(now / 53)) : 0;
}

/** Shows her own face on the bubble's name plate. */
export const showFace = (portrait: string | null | undefined) =>
  bubble.plate.setFace({ id: "yui", name: "Yui", ...(portrait && { portrait }) });

let landed = false;

/** Loads her recorded lines once after landing; arrive waits for a press, since it cannot sound before one. */
export function preloadSounds(): void {
  if (landed) return;
  landed = true;
  for (const [id, line] of Object.entries(LINES)) {
    if (id === "arrive" && !audio) continue;
    void recording(line.sound);
  }
}

export const showSound = () => {
  if (button) show(button, true);
};

interface Speech {
  cancel(): void;
}

let current: Speech | null = null;

function speak(line: Line, onPhrase?: (n: number) => void): Promise<void> {
  current?.cancel();
  bubble.leanTail(cloudLean());
  let cancelled = false;
  let cut = () => {};
  const cutPromise = new Promise<void>((resolve) => {
    cut = resolve;
  });
  const speech: Speech = {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      bubble.hideSpeech();
      written = false;
      cut();
    },
  };
  current = speech;
  written = true;
  announce(line.phrases.map((phrase) => phrase.text).join(" "));
  const ready = loadedBytes.get(line.sound);
  const sound = ready && !muted && audio ? playSound(ready, audio) : null;
  bubble.beginSpeech();
  const pause = (ms: number) => (ms > 0 ? Promise.race([wait(ms), cutPromise]) : Promise.resolve());

  return (async () => {
    let elapsed = 0;
    for (const [i, phrase] of line.phrases.entries()) {
      const start = Math.round(phrase.at * 1000);
      if (start > elapsed) await pause(start - elapsed);
      if (cancelled) return;
      elapsed = start;
      bubble.pushSpeech(i === 0 ? phrase.text : ` ${phrase.text}`);
      onPhrase?.(i);
    }
    await pause(Math.round(line.length * 1000) - elapsed);
    if (cancelled) return;
    bubble.endSpeech({ defer: true });
    if (sound) await Promise.race([sound, cutPromise]);
    if (cancelled) return;
    written = false;
    if (current === speech) current = null;
    bubble.finishSpeech();
  })();
}

/** Says the line in her bubble, phrase by phrase. */
export function say(id: LineId, onPhrase?: (n: number) => void): Promise<void> {
  return speak(LINES[id], onPhrase);
}

/** Says a short aside in her bubble, once per page and only in silence. */
export function aside(id: AsideId): Promise<void> {
  if (spoken.has(id) || current) return Promise.resolve();
  spoken.add(id);
  return speak(LINES[id]);
}
