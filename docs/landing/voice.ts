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
let landed = false;
let pressed = false;
const spoken = new Set<AsideId>();
const recordings = new Map<string, Promise<ArrayBuffer | null>>();
const loadedBytes = new Map<string, ArrayBuffer | null>();
const decoded = new Map<string, Promise<AudioBuffer | null>>();

interface Playing {
  source: AudioBufferSourceNode;
}
let playing: Playing | null = null;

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

/** Opens the sound, silent until a press. It takes about 120 ms, so it happens while nothing moves. */
export function openSound(): void {
  if (audio || typeof AudioContext === "undefined") return;
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  analyser.connect(context.destination);
  audio = { context, analyser };
  if (isPaused()) void context.suspend();
}

/** A browser lets a page make sound only from a press or a key. */
function unlock(): void {
  openSound();
  if (!audio) return;
  if (!isPaused() && audio.context.state === "suspended") void audio.context.resume();
  if (!pressed) {
    pressed = true;
    void recording(LINES.arrive.sound);
  }
  for (const [url, buffer] of loadedBytes) {
    if (buffer) void decode(url);
  }
}
addEventListener("pointerdown", unlock, { capture: true });
addEventListener("keydown", unlock, { capture: true });
addEventListener("pointerup", unlock, { capture: true });
addEventListener("click", unlock, { capture: true });

function recording(url: string): Promise<ArrayBuffer | null> {
  let loaded = recordings.get(url);
  if (!loaded) {
    loaded = fetch(url)
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null)
      .then((buffer) => {
        loadedBytes.set(url, buffer);
        if (buffer && audio) void decode(url);
        return buffer;
      });
    recordings.set(url, loaded);
  }
  return loaded;
}

function decode(url: string): Promise<AudioBuffer | null> {
  let pending = decoded.get(url);
  if (pending) return pending;
  const buffer = loadedBytes.get(url);
  if (!buffer || !audio) return Promise.resolve(null);
  const { context } = audio;
  pending = context.decodeAudioData(buffer.slice(0)).then(
    (data) => data as AudioBuffer | null,
    () => null,
  );
  decoded.set(url, pending);
  return pending;
}

function stopSound(): void {
  const active = playing;
  if (!active) return;
  playing = null;
  active.source.onended = null;
  try {
    active.source.stop();
  } catch {
    // A source that already ended has nothing to stop.
  }
  samples = null;
}

function startSound(buffer: AudioBuffer, sound: NonNullable<typeof audio>): Promise<void> {
  stopSound();
  const { context, analyser } = sound;
  const source = context.createBufferSource();
  source.buffer = buffer;
  volume = context.createGain();
  volume.gain.value = muted ? 0 : 1;
  source.connect(analyser);
  analyser.disconnect();
  analyser.connect(volume).connect(context.destination);
  samples = new Uint8Array(analyser.fftSize);
  const active: Playing = { source };
  playing = active;
  return new Promise<void>((done) => {
    source.onended = () => {
      if (playing === active) {
        playing = null;
        samples = null;
      }
      done();
    };
    source.start();
  });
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

/** Loads her recorded lines once after landing; arrive is fetched by the first press, since it cannot sound before one. */
export function preloadSounds(): void {
  if (landed) return;
  landed = true;
  for (const [id, line] of Object.entries(LINES)) {
    if (id === "arrive") continue;
    void recording(line.sound);
  }
}

/** Stops her bubble and sound at once, as Send and the film take over. */
export function hush(): void {
  const speech = current;
  current = null;
  speech?.cancel();
  bubble.hideSpeech();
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
      stopSound();
      bubble.hideSpeech();
      written = false;
      if (current === speech) current = null;
      cut();
    },
  };
  current = speech;
  written = true;
  announce(line.phrases.map((phrase) => phrase.text).join(" "));
  bubble.beginSpeech();
  const pause = (ms: number) => (ms > 0 ? Promise.race([wait(ms), cutPromise]) : Promise.resolve());

  return (async () => {
    let soundEnded: Promise<void> | null = null;
    const soundPlaying = () => !muted && audio?.context.state === "running";
    if (soundPlaying() && loadedBytes.get(line.sound)) {
      const buffer = await Promise.race([decode(line.sound), cutPromise]);
      if (cancelled) return;
      if (buffer && soundPlaying() && audio) soundEnded = startSound(buffer, audio);
    }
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
    if (soundEnded) {
      const cap = wait(500);
      const ended = await Promise.race([
        soundEnded.then(() => "sound" as const),
        cap.then(() => "cap" as const),
        cutPromise.then(() => "cut" as const),
      ]);
      if (ended === "cap") stopSound();
      if (cancelled || ended === "cut") return;
    }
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
