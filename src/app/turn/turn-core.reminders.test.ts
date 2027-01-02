// @vitest-environment jsdom
/** A reminder the user asked for, from the WebSocket frame to her voice and her bubble, under each hold. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sink = vi.hoisted(() => ({ playing: [] as (() => void)[] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock(
  "../../io/voice/tts/audio-player",
  () =>
    ({
      // A clip plays until the test ends it.
      createWebAudioSink: () => ({
        play: (
          _wav: ArrayBuffer,
          _onAmplitude: unknown,
          onStart?: (durationMs: number) => void,
        ) => {
          onStart?.(1_000);
          return new Promise<void>((resolve) => sink.playing.push(resolve));
        },
        stop: () => {},
      }),
    }) satisfies Partial<typeof import("../../io/voice/tts/audio-player")>,
);
vi.mock(
  "../../io/voice/stt-vad",
  () =>
    ({
      createSttVad: () => ({ start: async () => {}, stop: () => {}, dispose: async () => {} }),
    }) satisfies Partial<typeof import("../../io/voice/stt-vad")>,
);

import { wireGotIt } from "../../features/reminders";
import { setLocale } from "../../ui/i18n";
import { closePetWindows, petWindow } from "./test-helpers";

const REMINDER = "[TIME_SENSITIVE] It is 3. Time for the call.";

beforeEach(() => {
  sink.playing.length = 0;
  setLocale("en");
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
  // Under reduced motion a line shows whole at once.
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(closePetWindows);

async function open(display: "recede" | "voice_only" = "recede") {
  const w = await petWindow();
  w.settings.bubbleDisplaySettings.setMode(display);
  wireGotIt({ voice: w.core.voice, surfaces: w.surfaces });
  const settle = (ms = 100): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  await settle(0);
  const frame = (type: "render" | "speech", turn_id: string, speech: string) =>
    w.push(type === "render" ? "onRender" : "onSpeech", {
      type,
      turn_id,
      source: "agent",
      segments: [{ speech }],
    });
  const endTurn = (turn_id: string): void => w.push("onTurnEnd", { type: "turn_end", turn_id });
  return {
    ...w,
    settle,
    frame,
    endTurn,
    /** A whole turn the backend started. */
    send(turn_id: string, speech: string): void {
      frame("render", turn_id, speech);
      endTurn(turn_id);
    },
    /** Lets every clip queued so far play out. */
    async playOut(): Promise<void> {
      while (sink.playing.length > 0) {
        sink.playing.shift()?.();
        await settle();
      }
    },
    /** What the bubble shows, with its buttons; null while it is gone. */
    bubble() {
      const el = w.mount.querySelector<HTMLElement>(".yui-bubble")!;
      if (!el.classList.contains("is-visible") || el.classList.contains("is-receding")) return null;
      return {
        text: el.querySelector(".yui-bubble__text")!.textContent,
        buttons: [...el.querySelectorAll(".yui-bubble__speech-action button")].map(
          (button) => button.textContent,
        ),
      };
    },
    press: () =>
      w.mount.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button")?.click(),
  };
}

type Window = Awaited<ReturnType<typeof open>>;

const HOLDS: [string, (w: Window) => void][] = [
  [
    "a Focus",
    (w) => {
      w.rest.start("focus_25");
      w.rest.setVoiceOff(true);
    },
  ],
  ["a Rest", (w) => w.rest.start("hour")],
  [
    "an off span",
    (w) => w.settings.activeHoursSettings.setSpans([{ start: "00:00", end: "00:00", pace: "off" }]),
  ],
];

it.each([
  ["no hold", () => {}] as [string, (w: Window) => void],
  ...HOLDS,
])("in %s a marked render is spoken without its token and stays until Got it", async (_name, hold) => {
  const w = await open();
  hold(w);

  w.send("r1", REMINDER);
  await w.settle();
  await w.playOut();
  await w.settle(30_000);
  const kept = w.bubble();
  w.press();
  await w.settle();

  expect([w.synthesised, kept, w.bubble()]).toEqual([
    ["It is 3.", "Time for the call."],
    { text: "It is 3. Time for the call.", buttons: ["Got it"] },
    null,
  ]);
});

it.each(
  HOLDS,
)("in %s a reminder passes and the unmarked turns around it are dropped", async (_name, hold) => {
  const w = await open();
  hold(w);

  w.send("n1", "Here is the news.");
  w.send("r1", REMINDER);
  w.send("n2", "Here is the weather.");
  await w.settle();
  await w.playOut();

  expect([w.synthesised, w.bubble()?.text]).toEqual([
    ["It is 3.", "Time for the call."],
    "It is 3. Time for the call.",
  ]);
});

it.each([
  ["she is stepped aside", "manual"],
  ["a presentation runs", "presentation"],
  ["the screen is locked", "locked"],
] as const)("while %s in a Focus reminders wait, and on her return they are one line with one Got it", async (_name, kind) => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);
  w.setAway(kind, true);
  w.send("r1", "[TIME_SENSITIVE] Tea is ready.");
  w.send("n1", "Here is the news.");
  w.send("r2", REMINDER);
  // Neither a reset nor a lost connection drops what waits.
  w.push("onReset");
  w.push("onState", { kind: "connecting" });
  await w.settle(60_000);
  const away = [w.synthesised.length, w.bubble()];

  w.setAway(kind, false);
  await w.settle();
  await w.playOut();

  expect([away, w.synthesised, w.bubble()]).toEqual([
    [0, null],
    ["Tea is ready.", "It is 3.", "Time for the call."],
    { text: "Tea is ready.\nIt is 3. Time for the call.", buttons: ["Got it"] },
  ]);
  // Its turn is over, so a Stop has nothing to tell the backend.
  expect(w.stopTurn()).toEqual([]);
});

it("what waits plays once, and not while the screen stays locked after she is back", async () => {
  const w = await open();
  w.setAway("locked", true);
  w.setAway("manual", true);
  w.send("r1", "[TIME_SENSITIVE] Tea is ready.");
  w.setAway("manual", false);
  await w.settle();
  const said = [[...w.synthesised]];
  for (const locked of [false, true, false]) {
    w.setAway("locked", locked);
    await w.settle();
    await w.playOut();
    said.push([...w.synthesised]);
  }

  expect(said).toEqual([[], ["Tea is ready."], ["Tea is ready."], ["Tea is ready."]]);
});

it("keeps the newest five reminders that wait", async () => {
  const w = await open();
  w.setAway("manual", true);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) w.send(`r${n}`, `[TIME_SENSITIVE] Reminder ${n}.`);

  w.setAway("manual", false);
  await w.settle();
  await w.playOut();

  expect(w.synthesised).toEqual([3, 4, 5, 6, 7].map((n) => `Reminder ${n}.`));
});

it("the end of a Focus that waited too starts its turn once the reminder is said", async () => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);
  w.setAway("manual", true);
  w.send("r1", REMINDER);
  // The clock jumps near the end, and an edit makes the window read it again.
  vi.setSystemTime(new Date(2026, 5, 15, 10, 24, 58));
  w.settings.activeHoursSettings.setSpans([]);
  await w.settle(5_000);

  w.setAway("manual", false);
  await w.settle(1_000);
  const first = [w.told.length, w.bubble()?.text];
  await w.playOut();

  expect([first, w.told.length, w.synthesised]).toEqual([
    [0, "It is 3. Time for the call."],
    1,
    ["It is 3.", "Time for the call.", "Reply 1."],
  ]);
});

it("a marked reply sent sentence by sentence is spoken whole in a Focus", async () => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);

  w.frame("speech", "r1", "[TIME_SENSITIVE] It is 3.");
  w.frame("speech", "r1", "Time for the call.");
  w.send("r1", "Room 4.");
  await w.settle();
  await w.playOut();

  expect([w.synthesised, w.bubble()?.buttons]).toEqual([
    ["It is 3.", "Time for the call.", "Room 4."],
    ["Got it"],
  ]);
});

it("a mark that comes in a dropped turn lets that sentence and the rest of the turn through", async () => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);

  w.frame("speech", "r1", "Here is the news.");
  w.frame("speech", "r1", "[TIME_SENSITIVE] It is 3.");
  w.send("r1", "Time for the call.");
  await w.settle();
  await w.playOut();

  expect([w.synthesised, w.bubble()?.text]).toEqual([
    ["It is 3.", "Time for the call."],
    "It is 3.\nTime for the call.",
  ]);
});

it("a token sent before the first sentence marks the sentences that follow it", async () => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);

  w.frame("speech", "r1", "[TIME_SENSITIVE]");
  w.frame("speech", "r1", "It is 3.");
  w.send("r1", "Time for the call.");
  await w.settle();
  await w.playOut();

  expect([w.synthesised, w.bubble()?.buttons]).toEqual([
    ["It is 3.", "Time for the call."],
    ["Got it"],
  ]);
});

it("the rest of a reply whose start waited for her is one line with it, spoken in a Focus", async () => {
  const w = await open();
  w.rest.start("focus_25");
  w.rest.setVoiceOff(true);
  w.setAway("manual", true);
  w.frame("speech", "r1", "[TIME_SENSITIVE] It is 3.");

  w.setAway("manual", false);
  await w.settle();
  w.send("r1", "Time for the call.");
  await w.settle();
  await w.playOut();

  expect([w.synthesised, w.bubble()]).toEqual([
    ["It is 3.", "Time for the call."],
    { text: "It is 3.\nTime for the call.", buttons: ["Got it"] },
  ]);
});

it.each([
  "recede",
  "voice_only",
] as const)("a reminder queued behind her line keeps its Got it (%s)", async (display) => {
  const w = await open(display);
  w.send("n1", "Hi.");
  await w.settle();
  w.send("r1", REMINDER);
  await w.settle();
  const queued = w.bubble();
  sink.playing.shift()?.();
  await w.settle(30_000);

  const shown = { text: "It is 3. Time for the call.", buttons: ["Got it"] };
  expect([queued, w.bubble()]).toEqual([shown, shown]);
});

it("her next line of the same turn takes no Got it when the reminder before it ends", async () => {
  const w = await open();
  w.frame("render", "r1", REMINDER);
  w.send("r1", "Anything else?");
  await w.settle();

  sink.playing.shift()?.();
  await w.settle();
  sink.playing.shift()?.();
  await w.settle();

  expect(w.bubble()).toEqual({ text: "Anything else?", buttons: [] });
});

it("Got it keeps the keyboard focus when the reminder ends", async () => {
  const w = await open();
  w.send("r1", REMINDER);
  await w.settle();
  w.mount.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button")!.focus();

  await w.playOut();

  expect(document.activeElement?.textContent).toBe("Got it");
});

it("a reminder that comes while an Ask card holds her speech shows with its Got it once the card lets go", async () => {
  const w = await open();
  const breakOff = w.core.voice.speechPlayback.breakOff();
  await w.settle();
  void breakOff.say("Look at this card.", "ask_allow_interject");
  await w.settle();
  w.send("r1", REMINDER);
  await w.settle();

  breakOff.release(() => undefined);
  await w.playOut();
  await w.settle(30_000);

  expect(w.bubble()).toEqual({ text: "It is 3. Time for the call.", buttons: ["Got it"] });
});

it("a reminder that is cut off stays with its Got it, and her next line replaces it", async () => {
  const w = await open();
  w.send("r1", REMINDER);
  await w.settle();

  w.stopTurn();
  await w.settle(60_000);
  const cut = w.bubble();
  w.send("n1", "Hi.");
  await w.settle();

  expect([cut, w.bubble()]).toEqual([
    { text: "It is 3. Time for the call.", buttons: ["Got it"] },
    { text: "Hi.", buttons: [] },
  ]);
});

it("a reminder an Ask card's line spoke over comes back with its Got it", async () => {
  const w = await open();
  w.send("r1", REMINDER);
  await w.settle();
  const breakOff = w.core.voice.speechPlayback.breakOff();
  sink.playing.shift()?.();
  await w.settle();
  void breakOff.say("Look at this card.", "ask_allow_interject");
  await w.settle();
  const over = w.bubble();

  breakOff.release(() => undefined);
  await w.playOut();
  await w.settle(60_000);

  expect([over, w.bubble()]).toEqual([
    { text: "Look at this card.", buttons: [] },
    { text: "It is 3. Time for the call.", buttons: ["Got it"] },
  ]);
});
