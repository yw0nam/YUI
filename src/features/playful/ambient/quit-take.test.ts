/** quit-take.test.ts — her side of the Quit take: answers in place or takes the held pill, holds it, and pushes one turn after a put-back. */

import { expect, it } from "vitest";
import { createCharacterAvailability } from "../../../ambient/availability/character-availability";
import type { FillerTier } from "../../../config/validators/filler";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { MenuHold } from "../../../io/bridge/settings-bridge";
import type {
  FaceLease,
  HeldPillEvent,
  HeldPillPresentation,
  RenderEmotionSignal,
} from "../../../renderer";
import { createQuitTake, type QuitTakeDeps } from "./quit-take";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const CONTACT = { x: 10, y: 20, width: 30, height: 40 };
const CHEST = { x: 11, y: 21, width: 31, height: 41 };
const RELEASE = { x: 12, y: 22, width: 32, height: 42 };

interface SetupOptions {
  availability?: QuitTakeDeps["availability"];
  gateAllows?: boolean;
  standing?: boolean;
  conversationFree?: boolean;
  canClaimBody?: boolean;
  setHeldPill?: (presentation: HeldPillPresentation | null) => boolean;
  lines?: () => string[];
  askingFace?: QuitTakeDeps["askingFace"];
  preload?: (id: string) => Promise<void>;
  speakAsideAndWait?: (text: string, tier: FillerTier) => Promise<"spoken" | "cut">;
}

function setup(options: SetupOptions = {}) {
  const faces: string[] = [];
  const faceEvents: string[] = [];
  const faceLog: string[] = [];
  const presentations: (HeldPillPresentation | null)[] = [];
  const preloaded: string[] = [];
  const spoken: string[] = [];
  const spokenTiers: FillerTier[] = [];
  const pushes: BusEnvelope[] = [];
  const holds: (MenuHold | undefined)[] = [];
  const flags = {
    gateAllows: options.gateAllows ?? true,
    standing: options.standing ?? true,
    conversationFree: options.conversationFree ?? true,
    canClaimBody: options.canClaimBody ?? true,
  };
  const listeners = new Set<(event: HeldPillEvent) => void>();
  const speech = {
    speakAside: (text: string) => {
      spoken.push(text);
    },
    speakAsideAndWait: (text: string, tier: FillerTier) => {
      spoken.push(text);
      spokenTiers.push(tier);
      return options.speakAsideAndWait
        ? options.speakAsideAndWait(text, tier)
        : Promise.resolve<"spoken" | "cut">("cut");
    },
  };
  const take = createQuitTake({
    gate: { etiquetteAllows: () => flags.gateAllows },
    availability: options.availability ?? {
      isStanding: () => flags.standing,
      isConversationFree: () => flags.conversationFree,
      canClaimBody: () => flags.canClaimBody,
    },
    renderer: {
      setHeldPill: (presentation) => {
        presentations.push(presentation);
        return options.setHeldPill ? options.setHeldPill(presentation) : true;
      },
      onHeldPill: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      showFace: (emotion: RenderEmotionSignal): FaceLease => {
        faces.push(emotion.id);
        faceLog.push(`show:${emotion.id}`);
        return {
          release: () => {
            faceEvents.push(`release:${emotion.id}`);
            faceLog.push(`release:${emotion.id}`);
          },
          releaseAfterHold: () => {
            faceEvents.push(`releaseAfterHold:${emotion.id}`);
            faceLog.push(`releaseAfterHold:${emotion.id}`);
          },
        };
      },
      preloadMotion: (id) => {
        preloaded.push(id);
        return options.preload ? options.preload(id) : Promise.resolve();
      },
    },
    bus: {
      push: (envelope) => {
        pushes.push(envelope);
        return true;
      },
    },
    speech,
    lines: options.lines ?? (() => ["Wait, really?"]),
    askingFace: options.askingFace ?? (() => "sad"),
    labels: () => ({ label: "Quit", heldLabel: "Quit?" }),
    now: () => 1_000,
  });
  take.subscribe(() => holds.push(take.hold()));
  const emit = (event: HeldPillEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };
  return {
    take,
    emit,
    flags,
    faces,
    faceEvents,
    faceLog,
    presentations,
    preloaded,
    spoken,
    spokenTiers,
    pushes,
    holds,
    listenerCount: () => listeners.size,
  };
}

it.each<[string, SetupOptions, string[], string[]]>([
  ["the gate refuses", { gateAllows: false }, [], []],
  ["she is not standing", { standing: false }, [], []],
  ["her conversation is busy", { conversationFree: false }, [], []],
  ["her body cannot be claimed", { canClaimBody: false }, [], []],
  [
    "the renderer refuses the take",
    { setHeldPill: () => false },
    ["surprised"],
    ["release:surprised"],
  ],
])("answers in place when %s", async (_name, options, faces, faceEvents) => {
  const h = setup(options);

  await h.take.request("left");

  expect(h.holds).toEqual([{ phase: "in_place" }]);
  expect(h.take.hold()).toBeUndefined();
  expect([h.faces, h.spoken, h.pushes]).toEqual([faces, [], []]);
  expect(h.faceEvents).toEqual(faceEvents);
});

it("reports holding the Quit pill only while she has it, from contact through put-back", async () => {
  const h = setup();

  expect(h.take.holding()).toBeNull();
  await h.take.request("left");
  expect(h.take.holding()).toBeNull();
  h.emit({ beat: "contact", rect: CONTACT });
  expect(h.take.holding()).toBe("quit_pill");
  h.emit({ beat: "at_chest", rect: CHEST });
  expect(h.take.holding()).toBe("quit_pill");
  h.take.putBack();
  expect(h.take.holding()).toBe("quit_pill");
  h.emit({ beat: "release", rect: RELEASE });
  expect(h.take.holding()).toBeNull();
  h.emit({ beat: "done", rect: null });
  expect(h.take.holding()).toBeNull();
});

it("clears holding when a take is put back before contact or disposed while held", async () => {
  const aborted = setup();
  await aborted.take.request("left");
  expect(aborted.take.holding()).toBeNull();
  aborted.take.putBack();
  expect(aborted.take.holding()).toBeNull();

  const disposed = setup();
  await disposed.take.request("left");
  disposed.emit({ beat: "contact", rect: CONTACT });
  disposed.emit({ beat: "at_chest", rect: CHEST });
  expect(disposed.take.holding()).toBe("quit_pill");
  disposed.take.dispose();
  expect(disposed.take.holding()).toBeNull();
});

it("reports the hold phases from reach through return to absent, one ordered list", async () => {
  const h = setup();

  await h.take.request("right");
  const phases = [h.take.hold()];
  h.emit({ beat: "contact", rect: CONTACT });
  phases.push(h.take.hold());
  h.emit({ beat: "at_chest", rect: CHEST });
  phases.push(h.take.hold());
  h.take.putBack();
  phases.push(h.take.hold());
  h.emit({ beat: "release", rect: RELEASE });
  phases.push(h.take.hold());
  h.emit({ beat: "done", rect: null });
  phases.push(h.take.hold());

  expect(phases).toEqual([
    { phase: "reach" },
    { phase: "carry", rect: CONTACT },
    { phase: "held", rect: CHEST },
    { phase: "held", rect: CHEST },
    { phase: "return", rect: RELEASE },
    undefined,
  ]);
});

it.each([
  ["left", false],
  ["right", true],
] as const)("starts a take on the %s column with the labels and asks to return it", async (side, mirror) => {
  const h = setup();

  await h.take.request(side);
  h.emit({ beat: "contact", rect: CONTACT });
  h.take.putBack();

  expect(h.presentations).toEqual([
    { phase: "take", mirror, label: "Quit", heldLabel: "Quit?" },
    { phase: "return", mirror, label: "Quit", heldLabel: "Quit?" },
  ]);
});

it("pushes one cancelled turn when she releases the pill after a put-back", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "release", rect: RELEASE });
  h.emit({ beat: "done", rect: null });
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
});

it("pushes the cancelled turn at done when the release beat was skipped", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "done", rect: null });
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
  expect(h.take.hold()).toBeUndefined();
});

it("pushes no turn when the menu closes while she holds the pill", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.drop();
  h.take.drop();

  expect(h.holds).toEqual([
    { phase: "reach" },
    { phase: "carry", rect: CONTACT },
    { phase: "held", rect: CHEST },
    undefined,
  ]);
  expect(h.pushes).toEqual([]);
  expect(h.presentations.at(-1)).toBeNull();
  expect(h.faceEvents).toEqual(["release:surprised", "release:sad"]);
});

it("pushes no turn when she puts the pill back before contact", async () => {
  const h = setup();

  await h.take.request("left");
  h.take.putBack();

  expect(h.holds).toEqual([{ phase: "reach" }, undefined]);
  expect(h.pushes).toEqual([]);
  expect(h.presentations.at(-1)).toBeNull();
  expect(h.faceEvents).toEqual(["release:surprised"]);
});

it("pushes the cancelled turn when the pill drops after a put-back before its release", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "dropped", rect: null });
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
  expect(h.holds).toEqual([
    { phase: "reach" },
    { phase: "carry", rect: CONTACT },
    { phase: "held", rect: CHEST },
    undefined,
  ]);
  expect(h.faceEvents).toEqual(["release:surprised", "release:sad", "release:happy"]);
});

it("pushes the cancelled turn when the menu closes after a put-back before its release", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.take.drop();
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
  expect(h.holds.at(-1)).toBeUndefined();
});

it.each<[string, () => string[], string[]]>([
  ["a line", () => ["Wait, really?"], ["Wait, really?"]],
  ["an empty tier", () => [], []],
])("speaks the quit line once at her chest with %s", async (_name, lines, spoken) => {
  const h = setup({ lines });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });

  expect(h.holds).toEqual([
    { phase: "reach" },
    { phase: "carry", rect: CONTACT },
    { phase: "held", rect: CHEST },
  ]);
  expect(h.spoken).toEqual(spoken);
});

it("shows her face for the take, the hold, hover and the return, as one ordered list", async () => {
  const h = setup({ askingFace: () => "embarrassed" });

  await h.take.request("left");
  h.take.hover("slot");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.hover("held");
  h.take.hover("slot");
  h.take.hover(null);
  h.take.putBack();
  h.take.hover("slot");
  h.emit({ beat: "done", rect: null });

  expect(h.faces).toEqual([
    "surprised",
    "embarrassed",
    "surprised",
    "happy",
    "embarrassed",
    "happy",
  ]);
  expect(h.faceEvents).toEqual([
    "release:surprised",
    "release:embarrassed",
    "release:surprised",
    "release:happy",
    "release:embarrassed",
    "releaseAfterHold:happy",
  ]);
});

it("rests on her own face while asking when quit_confirm has no emotion, as one ordered list", async () => {
  const h = setup({ askingFace: () => null });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.hover("slot");
  h.take.hover(null);

  expect(h.faceLog).toEqual(["show:surprised", "release:surprised", "show:happy", "release:happy"]);
});

it("leaves the hold absent when a take during the return is refused", async () => {
  let acceptTake = true;
  const h = setup({
    setHeldPill: (presentation) => (presentation?.phase === "take" ? acceptTake : true),
  });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "release", rect: RELEASE });
  await flush();
  acceptTake = false;
  const before = h.holds.length;
  await h.take.request("right");

  expect(h.holds.slice(before)).toEqual([{ phase: "in_place" }]);
  expect(h.take.hold()).toBeUndefined();
  expect(h.faceEvents).toEqual([
    "release:surprised",
    "release:sad",
    "release:happy",
    "release:surprised",
  ]);
  expect(h.pushes).toHaveLength(1);
});

it("cancels a request whose clips are still loading when the menu closes", async () => {
  let finish!: () => void;
  const loading = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const h = setup({ preload: () => loading });

  const pending = h.take.request("left");
  h.take.drop();
  finish();
  await pending;

  expect(h.preloaded).toEqual(["quit_take", "quit_return"]);
  expect(h.presentations).toEqual([null]);
  expect(h.faces).toEqual(["surprised"]);
  expect(h.faceEvents).toEqual(["release:surprised"]);
  expect(h.take.hold()).toBeUndefined();
  expect(h.pushes).toEqual([]);
});

it("unsubscribes from the renderer's beats and cancels a pending request on dispose", async () => {
  let finish!: () => void;
  const loading = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const h = setup({ preload: () => loading });
  expect(h.listenerCount()).toBe(1);

  const pending = h.take.request("left");
  h.take.dispose();
  finish();
  await pending;
  h.emit({ beat: "contact", rect: CONTACT });

  expect(h.listenerCount()).toBe(0);
  expect(h.preloaded).toEqual(["quit_take", "quit_return"]);
  expect(h.presentations.at(-1)).toBeNull();
  expect(h.take.hold()).toBeUndefined();
  expect(h.faces).toEqual(["surprised"]);
  expect(h.faceEvents).toEqual(["release:surprised"]);
});

it("ignores a request while another is pending or a take is running", async () => {
  let finish!: () => void;
  const loading = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const h = setup({ preload: () => loading });

  const first = h.take.request("left");
  const second = h.take.request("right");
  finish();
  await Promise.all([first, second]);
  await h.take.request("left");

  expect(h.preloaded).toEqual(["quit_take", "quit_return"]);
  expect(h.presentations).toEqual([
    { phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" },
  ]);
});

it("ends the take and pushes one turn when the renderer refuses the return", async () => {
  const h = setup({ setHeldPill: (presentation) => presentation?.phase !== "return" });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  await flush();

  expect(h.take.hold()).toBeUndefined();
  expect(h.presentations.at(-1)).toBeNull();
  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
  h.take.drop();
  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
});

it("shows surprised before the clips load and answers in place when a preload rejects", async () => {
  let finish!: () => void;
  const loading = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const early = setup({ preload: () => loading });
  const pending = early.take.request("left");
  expect(early.faces).toEqual(["surprised"]);
  finish();
  await pending;

  const rejecting = setup({ preload: () => Promise.reject(new Error("offline")) });
  await rejecting.take.request("left");
  expect(rejecting.holds).toEqual([{ phase: "in_place" }]);
  expect(rejecting.take.hold()).toBeUndefined();
  expect(rejecting.faceEvents).toEqual(["release:surprised"]);
});

it("lets a return finish when the menu closes after its release beat and ignores its late done", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "release", rect: RELEASE });
  h.take.drop();

  expect(h.presentations).toEqual([
    { phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" },
    { phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" },
  ]);
  expect(h.faceEvents.at(-1)).toBe("releaseAfterHold:happy");
  expect(h.take.hold()).toBeUndefined();

  await h.take.request("right");
  h.emit({ beat: "done", rect: null });

  expect(h.take.hold()).toEqual({ phase: "reach" });
});

it("speaks no line when the conversation is busy at her chest", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.flags.conversationFree = false;
  h.emit({ beat: "at_chest", rect: CHEST });

  expect(h.holds).toEqual([
    { phase: "reach" },
    { phase: "carry", rect: CONTACT },
    { phase: "held", rect: CHEST },
  ]);
  expect(h.spoken).toEqual([]);
});

it("keeps notifying the other subscribers and resolves when one subscriber throws", async () => {
  const h = setup();
  let calls = 0;
  h.take.subscribe(() => {
    throw new Error("boom");
  });
  h.take.subscribe(() => {
    calls += 1;
  });
  let rejected: unknown;
  await h.take.request("left").catch((err) => {
    rejected = err;
  });

  expect(rejected).toBeUndefined();
  expect(calls).toBe(1);
  expect(h.holds).toEqual([{ phase: "reach" }]);
});

it("releases the pill with no turn when it drops while she holds it", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.emit({ beat: "dropped", rect: null });

  expect(h.take.hold()).toBeUndefined();
  expect(h.faceEvents).toEqual(["release:surprised", "release:sad"]);
  expect(h.pushes).toEqual([]);
});

it("speaks one quit line for each of two takes in a row", async () => {
  const h = setup();

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.drop();
  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });

  expect(h.spoken).toEqual(["Wait, really?", "Wait, really?"]);
  expect(h.spokenTiers).toEqual(["quit_confirm", "quit_confirm"]);
});

it("waits for the in-flight quit aside before pushing the cancelled turn", async () => {
  const aside = deferred<"spoken" | "cut">();
  const h = setup({ speakAsideAndWait: () => aside.promise });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.putBack();
  h.emit({ beat: "release", rect: RELEASE });
  h.emit({ beat: "done", rect: null });

  expect(h.pushes).toEqual([]);
  aside.resolve("spoken");
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy", said: "Wait, really?" } },
    },
  ]);
});

it("does not let a stale take's late aside leak into the next take", async () => {
  const first = deferred<"spoken" | "cut">();
  let take = 0;
  const h = setup({
    lines: () => [take++ === 0 ? "First?" : "Second?"],
    speakAsideAndWait: (text) => (text === "First?" ? first.promise : Promise.resolve("cut")),
  });

  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  h.take.drop();
  await h.take.request("left");
  h.emit({ beat: "contact", rect: CONTACT });
  h.emit({ beat: "at_chest", rect: CHEST });
  first.resolve("spoken");
  await flush();
  h.take.putBack();
  h.emit({ beat: "release", rect: RELEASE });
  h.emit({ beat: "done", rect: null });
  await flush();

  expect(h.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
});

it("records the aside only when it was heard, with the faces shown", async () => {
  const heard = setup({ speakAsideAndWait: () => Promise.resolve("spoken") });
  await heard.take.request("left");
  heard.emit({ beat: "contact", rect: CONTACT });
  heard.emit({ beat: "at_chest", rect: CHEST });
  await Promise.resolve();
  heard.take.putBack();
  heard.emit({ beat: "release", rect: RELEASE });
  heard.emit({ beat: "done", rect: null });

  expect(heard.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy", said: "Wait, really?" } },
    },
  ]);

  const cut = setup();
  await cut.take.request("left");
  cut.emit({ beat: "contact", rect: CONTACT });
  cut.emit({ beat: "at_chest", rect: CHEST });
  await Promise.resolve();
  cut.take.putBack();
  cut.emit({ beat: "release", rect: RELEASE });
  cut.emit({ beat: "done", rect: null });

  expect(cut.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.ui_quit_cancelled",
      ts: 1_000,
      payload: { reacted: { face: "happy" } },
    },
  ]);
});

it.each([
  ["perched on a window", true],
  ["standing", false],
] as const)("wires real availability into the take gate when %s", async (_name, perched) => {
  const h = setup({
    availability: createCharacterAvailability({
      away: () => false,
      executorBusy: () => false,
      locomotionHeld: () => false,
      pipelineBusy: () => false,
      outstandingSpeech: () => false,
      posture: () => "standing",
      perched: () => perched,
      peeking: () => false,
      currentMotion: () => ({ kind: "ambient", transient: false }),
    }),
  });
  try {
    await h.take.request("left");

    expect(h.holds).toEqual([{ phase: perched ? "in_place" : "reach" }]);
    expect(h.presentations).toEqual(
      perched ? [] : [{ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" }],
    );
  } finally {
    h.take.dispose();
  }
});
