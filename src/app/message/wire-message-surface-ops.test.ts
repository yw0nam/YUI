// @vitest-environment jsdom
/**
 * Every pet → message surface op, sent through `createRemoteSurfaces` in the pet window and drawn by
 * `wireMessageSurfaceOps` in the message window, over one fake transport that copies each payload
 * the way a webview event does.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { guardrailsFixture } from "../../config/load-test-helpers";
import type { BridgeTransport } from "../../io/bridge/core/bridge-core";
import { createMessageBridge, type MessageControlOp } from "../../io/bridge/message/message-bridge";
import {
  createRemoteSurfaces,
  type InputErrorAction,
  type RemoteSurfaces,
} from "../../io/bridge/message/message-remote";
import type { MessageSurfaceOp, surfaceOps } from "../../io/bridge/message/surface-ops";
import type { MessageWindowMode } from "../../settings/panels/message-window-settings";
import { createSurfaces, type DraftSurfaces } from "../../ui/surfaces/surfaces";
import { createSurfacesRouter } from "../../ui/surfaces/surfaces-router";
import { noTool } from "../../ui/surfaces/test-helpers";
import { wireMessageSurfaceOps } from "./wire-message-surface-ops";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock(
  "../../logger",
  () => ({ createLogger: () => log }) satisfies Partial<typeof import("../../logger")>,
);

const LIMITS = guardrailsFixture().attachments;
const COMMANDS = [{ name: "status", description: "Info", args: "" }];
const REPLY = { kind: "settled" as const, name: "status", text: "OK" };
const QUOTE = { text: "hi", via: "voice" as const, images: 1 };
const LINES = [{ delivery: "urgent" as const, source: "gh", text: "CI failed" }];
const IMAGES = ["data:image/jpeg;base64,x"];
const DRAFT = { text: "안녕", images: IMAGES };
const DROPPED = [
  { token: "t1", name: "notes.md", kind: "file" as const, display_path: "~/notes.md" },
];
const THREADS = [
  { id: "gmail:18c2", source: "gmail", title: "Quote reply" },
  { id: "codex:7", source: "codex", title: "Fix the flaky test" },
];
const click = expect.any(Function);

const RECEIVER_METHODS = [
  "setCommands",
  "showCommandReply",
  "beginSpeech",
  "restoreSpeech",
  "pushSpeech",
  "speechPlayback",
  "endSpeech",
  "finishSpeech",
  "hideSpeech",
  "summonInput",
  "dismissInput",
  "setBusy",
  "showInputError",
  "showSpeechActions",
  "setAttachmentLimits",
  "quoteUser",
  "quoteSignals",
  "quoteTrigger",
  "settleQuote",
  "clearQuote",
  "restoreInput",
  "setThreads",
  "setFilePills",
] as const;

/** A copy of `message-bridge.test.ts`'s transport that also records each payload before the copy. */
function createFakeTransport(sent: unknown[]): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  return {
    emit(name, payload) {
      sent.push((payload as { payload: unknown }).payload);
      for (const cb of [...(listeners.get(name) ?? [])]) cb(JSON.parse(JSON.stringify(payload)));
    },
    listen(name, cb) {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(cb);
      return () => set!.delete(cb);
    },
  };
}

function setup() {
  const sent: unknown[] = [];
  const received: [string, unknown[]][] = [];
  const transport = createFakeTransport(sent);
  const petBridge = createMessageBridge(transport, { windowKind: "pet" });
  const messageBridge = createMessageBridge(transport, { windowKind: "message" });
  const remote = createRemoteSurfaces(petBridge);
  const record =
    (method: string) =>
    (...args: unknown[]) => {
      received.push([method, args]);
    };
  const fake = {
    ...Object.fromEntries(RECEIVER_METHODS.map((m) => [m, vi.fn(record(m))])),
    onCommandReplyClose: vi.fn(),
    // A hand-over reads the composer's open state and takes its draft.
    isInputOpen: vi.fn(() => true),
    takeDraft: vi.fn(() => {
      received.push(["takeDraft", []]);
      return DRAFT;
    }),
  } as unknown as DraftSurfaces;
  const name = { set: vi.fn(record("name.set")) };
  const focus = vi.fn(async () => {
    await Promise.resolve();
    received.push(["focusWindow", ["message"]]);
  });
  const plate = { setWaiting: vi.fn(record("plate.setWaiting")) };
  const things = {
    setAvailability: vi.fn(record("things.setAvailability")),
    open: vi.fn(record("things.open")),
  };
  wireMessageSurfaceOps({ bridge: messageBridge, surfaces: fake, plate, name, focus, things });
  sent.length = 0;
  return { sent, received, remote, petBridge, fake };
}

beforeEach(() => {
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

interface Row {
  /** The case title; the op name when absent. */
  title?: string;
  send(remote: RemoteSurfaces): void;
  wire: MessageSurfaceOp;
  /** The control op the message window answers with, sent after the surface op. */
  reply?: MessageControlOp;
  received: [string, unknown[]][];
}

const ROWS: Record<keyof typeof surfaceOps, Row[]> = {
  waiting: [
    {
      send: (r) => r.setWaiting(true),
      wire: { op: "waiting", waiting: true },
      received: [["plate.setWaiting", [true]]],
    },
  ],
  commands: [
    {
      send: (r) => r.setCommands(COMMANDS),
      wire: { op: "commands", commands: COMMANDS },
      received: [["setCommands", [COMMANDS]]],
    },
  ],
  "command-reply": [
    {
      send: (r) => r.showCommandReply(REPLY),
      wire: { op: "command-reply", reply: REPLY },
      received: [["showCommandReply", [REPLY]]],
    },
  ],
  "attachment-limits": [
    {
      send: (r) => r.setAttachmentLimits(LIMITS),
      wire: { op: "attachment-limits", limits: LIMITS },
      received: [["setAttachmentLimits", [LIMITS]]],
    },
  ],
  name: [
    {
      send: (r) => r.setName("Yui"),
      wire: { op: "name", name: "Yui" },
      received: [["name.set", ["Yui"]]],
    },
  ],
  busy: [
    {
      send: (r) => r.setBusy(true),
      wire: { op: "busy", busy: true },
      received: [["setBusy", [true]]],
    },
  ],
  begin: [
    { send: (r) => r.beginSpeech(), wire: { op: "begin" }, received: [["beginSpeech", []]] },
    {
      title: "begin a break-off line",
      send: (r) => r.beginSpeech(undefined, { aside: true, parks: "new" }),
      wire: { op: "begin", aside: true, parks: "new" },
      received: [["beginSpeech", [undefined, { aside: true, parks: "new" }]]],
    },
  ],
  restore: [
    {
      send: (r) => r.restoreSpeech(),
      wire: { op: "restore" },
      received: [["restoreSpeech", []]],
    },
  ],
  push: [
    {
      title: "push a sentence",
      send: (r) => r.pushSpeech("hello", undefined, 3),
      wire: { op: "push", text: "hello", sentence: 3 },
      received: [["pushSpeech", ["hello", undefined, 3]]],
    },
    {
      title: "push text with no sentence number",
      send: (r) => r.pushSpeech("hello"),
      wire: { op: "push", text: "hello" },
      received: [["pushSpeech", ["hello", undefined, undefined]]],
    },
  ],
  playback: [
    {
      title: "playback start",
      send: (r) => r.speechPlayback({ sentence: 1, type: "start", durationMs: 1200 }),
      wire: { op: "playback", event: { sentence: 1, type: "start", durationMs: 1200 } },
      received: [["speechPlayback", [{ sentence: 1, type: "start", durationMs: 1200 }]]],
    },
    {
      title: "playback end",
      send: (r) => r.speechPlayback({ sentence: 1, type: "end" }),
      wire: { op: "playback", event: { sentence: 1, type: "end" } },
      received: [["speechPlayback", [{ sentence: 1, type: "end" }]]],
    },
  ],
  end: [
    {
      title: "end with no options",
      send: (r) => r.endSpeech(),
      wire: { op: "end" },
      received: [["endSpeech", [undefined]]],
    },
    {
      title: "end deferred",
      send: (r) => r.endSpeech({ defer: true }),
      wire: { op: "end", defer: true },
      received: [["endSpeech", [{ defer: true }]]],
    },
    {
      title: "end with defer false",
      send: (r) => r.endSpeech({ defer: false }),
      wire: { op: "end" },
      received: [["endSpeech", [undefined]]],
    },
  ],
  finish: [
    {
      send: (r) => r.finishSpeech(),
      wire: { op: "finish" },
      received: [["finishSpeech", [undefined]]],
    },
    {
      title: "finish with playback outcome",
      send: (r) => r.finishSpeech({ played: true, failed: false }),
      wire: { op: "finish", played: true, failed: false },
      received: [["finishSpeech", [{ played: true, failed: false }]]],
    },
  ],
  hide: [{ send: (r) => r.hideSpeech(), wire: { op: "hide" }, received: [["hideSpeech", []]] }],
  "summon-input": [
    {
      title: "summon-input after focus",
      send: (r) => r.summonInput(DRAFT),
      wire: { op: "summon-input", draft: DRAFT },
      received: [
        ["focusWindow", ["message"]],
        ["summonInput", [DRAFT]],
      ],
    },
  ],
  "dismiss-input": [
    {
      send: (r) => r.dismissInput(),
      wire: { op: "dismiss-input" },
      received: [["dismissInput", []]],
    },
  ],
  "hand-over-input": [
    {
      send: (r) => r.handOverInput(7),
      wire: { op: "hand-over-input", id: 7 },
      reply: { op: "input-draft", id: 7, draft: DRAFT },
      received: [
        ["takeDraft", []],
        ["dismissInput", []],
      ],
    },
  ],
  "clear-input": [
    {
      send: (r) => r.clearInput(),
      wire: { op: "clear-input" },
      received: [
        ["takeDraft", []],
        ["dismissInput", []],
      ],
    },
  ],
  "input-error": [
    {
      title: "input-error with an action",
      send: (r) => r.showInputError("no backend", { label: "Open Advanced", onClick: vi.fn() }),
      wire: { op: "input-error", message: "no backend", action: { label: "Open Advanced" } },
      received: [["showInputError", ["no backend", { label: "Open Advanced", onClick: click }]]],
    },
    {
      title: "input-error with the composer's retry",
      send: (r) => r.showInputError("no response", "retry"),
      wire: { op: "input-error", message: "no response", retry: true },
      received: [["showInputError", ["no response", "retry"]]],
    },
    {
      title: "input-error with no action",
      send: (r) => r.showInputError("no backend"),
      wire: { op: "input-error", message: "no backend" },
      received: [["showInputError", ["no backend", undefined]]],
    },
  ],
  "speech-actions": [
    {
      title: "speech-actions with a busy action",
      send: (r) =>
        r.showSpeechActions([
          { label: "Hear the controls", onClick: vi.fn() },
          { label: "Connecting…", busy: true, onClick: vi.fn() },
        ]),
      wire: {
        op: "speech-actions",
        actions: [{ label: "Hear the controls" }, { label: "Connecting…", busy: true }],
      },
      received: [
        [
          "showSpeechActions",
          [
            [
              { label: "Hear the controls", busy: undefined, onClick: click },
              { label: "Connecting…", busy: true, onClick: click },
            ],
          ],
        ],
      ],
    },
  ],
  quote: [
    {
      send: (r) => r.quoteUser(QUOTE),
      wire: { op: "quote", quote: QUOTE },
      received: [["quoteUser", [QUOTE]]],
    },
  ],
  "quote-signals": [
    {
      send: (r) => r.quoteSignals(LINES),
      wire: { op: "quote-signals", lines: LINES },
      received: [["quoteSignals", [LINES]]],
    },
  ],
  "quote-trigger": [
    {
      send: (r) => r.quoteTrigger("09:00 Morning greeting"),
      wire: { op: "quote-trigger", text: "09:00 Morning greeting" },
      received: [["quoteTrigger", ["09:00 Morning greeting"]]],
    },
  ],
  "settle-quote": [
    { send: (r) => r.settleQuote(), wire: { op: "settle-quote" }, received: [["settleQuote", []]] },
  ],
  "clear-quote": [
    { send: (r) => r.clearQuote(), wire: { op: "clear-quote" }, received: [["clearQuote", []]] },
  ],
  "restore-input": [
    {
      send: (r) => r.restoreInput("hi", IMAGES),
      wire: { op: "restore-input", text: "hi", images: IMAGES },
      received: [["restoreInput", ["hi", IMAGES]]],
    },
  ],
  threads: [
    {
      send: (r) => r.setThreads(THREADS),
      wire: { op: "threads", threads: THREADS },
      received: [["setThreads", [THREADS]]],
    },
  ],
  files: [
    {
      send: (r) => r.setFilePills(DROPPED),
      wire: { op: "files", items: DROPPED },
      received: [["setFilePills", [DROPPED]]],
    },
  ],
  "open-things": [
    { send: (r) => r.openThings(), wire: { op: "open-things" }, received: [["things.open", []]] },
  ],
  "things-availability": [
    {
      send: (r) => r.setThingsAvailability("agent"),
      wire: { op: "things-availability", value: "agent" },
      received: [["things.setAvailability", ["agent"]]],
    },
  ],
};

it.each(
  Object.entries(ROWS).flatMap(([op, rows]) =>
    rows.map((row) => ({ ...row, title: row.title ?? op })),
  ),
)("carries $title from the pet window to the message window's surfaces", async (row) => {
  const { sent, received, remote } = setup();

  row.send(remote);
  await vi.advanceTimersByTimeAsync(40);

  expect(sent).toStrictEqual(row.reply ? [row.wire, row.reply] : [row.wire]);
  expect(received).toStrictEqual(row.received);
});

it("opens the list once the summoned input is open in the message window", async () => {
  const { received, remote, fake } = setup();
  vi.mocked(fake.isInputOpen).mockReturnValue(false);

  remote.summonInput();
  remote.openThings();
  await vi.advanceTimersByTimeAsync(40);

  expect(received).toEqual([
    ["focusWindow", ["message"]],
    ["summonInput", [undefined]],
    ["things.open", []],
  ]);
});

it.each([
  {
    title: "the input error action",
    show: (r: RemoteSurfaces, onClick: () => void) =>
      r.showInputError("no backend", { label: "Open Advanced", onClick }),
    clickReceived: (fake: DraftSurfaces) =>
      (vi.mocked(fake.showInputError).mock.calls[0]![1] as InputErrorAction).onClick(),
  },
  {
    title: "the second speech action",
    show: (r: RemoteSurfaces, onClick: () => void) =>
      r.showSpeechActions([
        { label: "Hear the controls", onClick: vi.fn() },
        { label: "Connecting…", onClick },
      ]),
    clickReceived: (fake: DraftSurfaces) =>
      vi.mocked(fake.showSpeechActions).mock.calls[0]![0][1]!.onClick(),
  },
])("runs the pet-side click of $title when the message window's copy is clicked", async (row) => {
  const { fake, remote } = setup();
  const onClick = vi.fn();
  row.show(remote, onClick);
  await vi.advanceTimersByTimeAsync(40);

  row.clickReceived(fake);

  expect(onClick).toHaveBeenCalledExactlyOnceWith();
});

it.each(["nope", "toString"])("logs an op named %s that has no entry and draws nothing", (name) => {
  const { petBridge, received } = setup();

  petBridge.emitSurface({ op: name } as unknown as MessageSurfaceOp);

  expect(log.warn).toHaveBeenCalledExactlyOnceWith("unhandled_surface_op", {
    op: JSON.stringify({ op: name }),
  });
  expect(received).toStrictEqual([]);
});

it("draws main's attached Threads in its popped composer only, sends them with an empty field, and asks to remove one from its ×", () => {
  const transport = createFakeTransport([]);
  const windowOf = (preset: string, kind: "pet" | "message") => {
    history.replaceState(null, "", `/?preset=${preset}`);
    return createMessageBridge(transport, { windowKind: kind });
  };
  const pet = windowOf("main", "pet");
  const composerOf = (bridge: ReturnType<typeof createMessageBridge>) => {
    const surfaces = createSurfaces({ tool: noTool, mount: document.createElement("div") });
    wireMessageSurfaceOps({
      bridge,
      surfaces,
      plate: { setWaiting() {} },
      name: { set: () => {} },
      things: null,
    });
    return surfaces;
  };
  const popped = composerOf(windowOf("main", "message"));
  const bound = composerOf(windowOf("bound", "message"));
  history.replaceState(null, "", "/");
  const chips = (surfaces: DraftSurfaces) =>
    [...surfaces.el.querySelectorAll(".yui-input__thread")].map((chip) => chip.textContent);

  pet.emitSurface({ op: "threads", threads: THREADS });

  expect(chips(popped)).toEqual(["Thread · Quote reply", "Thread · Fix the flaky test"]);
  expect(chips(bound)).toEqual([]);

  const submitted = vi.fn();
  const removed = vi.fn();
  popped.onSubmit(submitted);
  popped.onThreadRemove(removed);
  popped.el
    .querySelector(".yui-input__field")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  popped.el.querySelector<HTMLButtonElement>(".yui-input__thread button")!.click();

  expect(submitted).toHaveBeenCalledExactlyOnceWith("", [], THREADS);
  expect(removed).toHaveBeenCalledExactlyOnceWith(THREADS[0]);
});

describe("buttons tied to one line, with her chat in the message window", () => {
  const QUESTION = { turn_id: "7", event_name: "focus.break_ended" };
  const EARLIER = { turn_id: "6", event_name: "backend" };

  /** Her routed surfaces over both windows' real bubbles, with the message window popped out. */
  function windows() {
    const transport = createFakeTransport([]);
    const open = () => {
      const mount = document.body.appendChild(document.createElement("div"));
      return createSurfaces({ tool: noTool, mount, compact: true });
    };
    const pet = open();
    const message = open();
    wireMessageSurfaceOps({
      bridge: createMessageBridge(transport, { windowKind: "message" }),
      surfaces: message,
      plate: { setWaiting() {} },
      name: { set() {} },
      things: null,
    });
    let mode: MessageWindowMode = "popped";
    const modeListeners = new Set<(mode: MessageWindowMode) => void>();
    const her = createSurfacesRouter({
      local: pet,
      remote: createRemoteSurfaces(createMessageBridge(transport, { windowKind: "pet" })),
      stream: createRemoteSurfaces(
        createMessageBridge(createFakeTransport([]), { windowKind: "pet" }),
      ),
      getMode: () => mode,
      subscribeMode(cb) {
        modeListeners.add(cb);
        return () => modeListeners.delete(cb);
      },
      shown: { get: () => false, subscribe: () => () => {} },
    });
    const buttons = (side: DraftSurfaces) =>
      [...side.el.querySelectorAll(".yui-bubble__speech-action button")].map((b) => b.textContent);
    const again = vi.fn();
    return {
      her,
      message,
      again,
      setMode(next: MessageWindowMode): void {
        mode = next;
        for (const cb of modeListeners) cb(next);
      },
      say(identity: typeof QUESTION): void {
        her.beginSpeech(identity);
        her.pushSpeech("Shall we go again?", identity);
        her.endSpeech({ defer: true });
        her.finishSpeech({ played: true, failed: false });
      },
      aside(): void {
        her.beginSpeech(undefined, { aside: true });
        her.pushSpeech("Hmm.");
        her.endSpeech({ defer: true });
        her.finishSpeech({ played: true, failed: false });
      },
      ask: (opts?: { expiresMs: number }): void =>
        her.showSpeechActions(
          [
            { label: "Another 25 min", onClick: again },
            { label: "Not now", onClick: () => her.hideSpeech() },
          ],
          { for: QUESTION, ...opts },
        ),
      /** The buttons on the pet window's bubble, then on the message window's. */
      shown: () => [buttons(pet), buttons(message)],
      press: (index: number): void =>
        message.el
          .querySelectorAll<HTMLButtonElement>(".yui-bubble__speech-action button")
          [index]?.click(),
      isUp: () => message.el.querySelector(".yui-bubble")!.classList.contains("is-visible"),
    };
  }

  const PAIR = ["Another 25 min", "Not now"];

  it("shows them under the line there, and a click reaches the pet window", () => {
    const w = windows();
    w.say(QUESTION);
    w.ask();
    vi.advanceTimersByTime(20);
    const up = [w.shown(), w.isUp()];

    w.press(0);
    w.press(1);

    expect(up).toEqual([[[], PAIR], true]);
    expect(w.again).toHaveBeenCalledTimes(1);
    expect([w.shown(), w.isUp()]).toEqual([[[], []], false]);
  });

  it("brings them back there after an aside, and a click still reaches the pet window", () => {
    const w = windows();
    w.say(QUESTION);
    w.ask();
    w.aside();
    const over = w.shown();
    vi.advanceTimersByTime(30_000);
    const back = w.shown();
    w.press(0);

    w.aside();
    w.her.showSpeechActions([], { for: QUESTION });
    vi.advanceTimersByTime(30_000);

    expect([over, back, w.shown()]).toEqual([
      [[], []],
      [[], PAIR],
      [[], []],
    ]);
    expect(w.again).toHaveBeenCalledTimes(1);
  });

  it.each([
    "popped",
    "docked",
  ] as const)("a new list for a line an aside covers is the one it comes back with (%s)", (mode) => {
    const w = windows();
    w.setMode(mode);
    w.say(QUESTION);
    w.ask();
    w.aside();
    w.her.showSpeechActions([{ label: "Reconnect", onClick: w.again }], { for: QUESTION });
    const over = w.shown();
    vi.advanceTimersByTime(30_000);
    const back = w.shown();
    w.her.showSpeechActions([{ label: "Connecting…", busy: true, onClick: () => {} }], {
      for: QUESTION,
    });

    const at = (labels: string[]) => (mode === "popped" ? [[], labels] : [labels, []]);
    expect([over, back, w.shown()]).toEqual([at([]), at(["Reconnect"]), at(["Connecting…"])]);
  });

  it("shows none for a line she has spoken past, or one the user closed there", () => {
    const w = windows();
    w.say(QUESTION);
    w.say(EARLIER);
    w.ask();
    const past = w.shown();

    w.say(QUESTION);
    w.message.el.querySelector<HTMLButtonElement>(".yui-bubble__close")!.click();
    w.ask();

    expect([past, w.shown()]).toEqual([
      [[], []],
      [[], []],
    ]);
  });

  it("takes them away once they expire or are withdrawn, and the bubble then leaves", () => {
    const w = windows();
    w.say(QUESTION);
    w.ask({ expiresMs: 60_000 });
    vi.advanceTimersByTime(59_999);
    const before = w.shown();
    vi.advanceTimersByTime(1);
    const expired = w.shown();
    // The withdrawal of a list that already expired leaves the bubble its dwell.
    w.her.showSpeechActions([], { for: QUESTION });
    vi.advanceTimersByTime(30_000);
    const left = w.message.isOnScreen();

    w.say(QUESTION);
    w.ask();
    w.her.showSpeechActions([], { for: EARLIER });
    const kept = w.shown();
    w.her.showSpeechActions([], { for: QUESTION });

    expect([before, expired, left, kept, w.shown()]).toEqual([
      [[], PAIR],
      [[], []],
      false,
      [[], PAIR],
      [[], []],
    ]);
  });

  it.each([
    ["docked", "popped"],
    ["popped", "docked"],
  ] as const)("leaves no button on either bubble when the chat goes from %s to %s", (from, to) => {
    const w = windows();
    w.setMode(from);
    w.say(QUESTION);
    w.ask();
    const before = w.shown();

    w.setMode(to);
    w.ask();

    expect([before, w.shown()]).toEqual([from === "docked" ? [PAIR, []] : [[], PAIR], [[], []]]);
  });
});
