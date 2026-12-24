// @vitest-environment jsdom
/**
 * surfaces-router.test.ts — one Surfaces facade over two destinations.
 *
 * Every consumer keeps talking to a single `Surfaces`; the router sends the
 * bubble and input halves to whichever side the current mode names, keeps the
 * tool status and the anchor local, and hides the surface on the side being left
 * when the mode flips.
 *
 * The three sides are the module's boundaries, so each side fake records every
 * call as an `{ op, args }` entry in one ordered log, and the tests assert that
 * log instead of per-method spies.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wireMessageSurfaceOps } from "../../app/message/wire-message-surface-ops";
import { wireBackendCommands } from "../../app/turn/websocket/wire-backend-commands";
import { guardrailsFixture } from "../../config/load-test-helpers";
import type { AttachedFile, SkillCall } from "../../contract";
import type { BridgeTransport } from "../../io/bridge/core/bridge-core";
import { createMessageBridge } from "../../io/bridge/message/message-bridge";
import { createRemoteSurfaces, type RemoteSurfaces } from "../../io/bridge/message/message-remote";
import type { CommandReplyFrame } from "../../io/chat/websocket/websocket-frames";
import type { MessageWindowMode } from "../../settings/panels/message-window-settings";
import type { SkillSubmitHandler } from "../commands/command-input";
import { setLocale } from "../i18n";
import { createMessagePlate } from "../message/message-plate";
import { withPlateState } from "../message/plate-state";
import { createSurfaces, type DraftSurfaces, type Surfaces } from "./surfaces";
import { createSurfacesRouter, type RoutedSurfaces } from "./surfaces-router";
import { noTool } from "./test-helpers";

/** The caps configs/guardrails.json delivers through setAttachmentLimits. */
const LIMITS = guardrailsFixture().attachments;

/** One boundary call: the op name and its args, in call order. */
interface LoggedOp {
  op: string;
  args: unknown[];
}

/** What a side fake records beyond its log. */
interface SideFake {
  /** Every call the router made on this side, in order. */
  readonly ops: LoggedOp[];
  /** What isInputOpen() reports. */
  inputOpen: boolean;
  /** The callbacks the router registered on this side. */
  readonly callbacks: {
    command?: (name: string, args: string) => boolean;
    commandReplyClose?: () => void;
    submit?: SkillSubmitHandler;
    stop?: () => void;
    fileRemove?: (token: string) => void;
    inputDraft?: (reply: { id: number; draft: { text: string; images: string[] } | null }) => void;
    composing?: (composing: boolean) => void;
    thingsPick?: (pick: unknown) => void;
  };
}

/** Args of every call of one op on one side, in order. */
const argsOf = (side: SideFake, op: string): unknown[][] =>
  side.ops.filter((entry) => entry.op === op).map((entry) => entry.args);

function makeLocal(): DraftSurfaces & SideFake {
  const ops: LoggedOp[] = [];
  const callbacks: SideFake["callbacks"] = {};
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push({ op, args });
    };
  const keep = (op: string, key: keyof SideFake["callbacks"]) => (cb: unknown) => {
    ops.push({ op, args: [cb] });
    callbacks[key] = cb as never;
  };
  return {
    el: document.createElement("div"),
    chipColumn: document.createElement("div"),
    askChipSlot: document.createElement("div"),
    ops,
    inputOpen: false,
    callbacks,
    isInputOpen() {
      return this.inputOpen;
    },
    setAsks: record("setAsks"),
    beginSpeech: record("beginSpeech"),
    restoreSpeech: record("restoreSpeech"),
    pushSpeech: record("pushSpeech"),
    endSpeech: record("endSpeech"),
    finishSpeech: record("finishSpeech"),
    speechPlayback: record("speechPlayback"),
    hideSpeech: record("hideSpeech"),
    onLineChange: () => () => {},
    onShown: () => () => {},
    isOnScreen: () => false,
    leanTail: record("leanTail"),
    showSpeechActions: record("showSpeechActions"),
    quoteUser: record("quoteUser"),
    quoteSignals: record("quoteSignals"),
    quoteTrigger: record("quoteTrigger"),
    settleQuote: record("settleQuote"),
    clearQuote: record("clearQuote"),
    showTool: record("showTool"),
    setToolHidden: record("setToolHidden"),
    finishTool: record("finishTool"),
    hideTool: record("hideTool"),
    summonInput: record("summonInput"),
    dismissInput: record("dismissInput"),
    takeDraft() {
      ops.push({ op: "takeDraft", args: [] });
      return null;
    },
    setCommands: record("setCommands"),
    setSkills: record("setSkills"),
    showCommandReply: record("showCommandReply"),
    onCommandReplyClose: keep("onCommandReplyClose", "commandReplyClose"),
    onCommand: keep("onCommand", "command"),
    onSubmit: keep("onSubmit", "submit"),
    onStop: keep("onStop", "stop"),
    onComposingChange(cb) {
      callbacks.composing = cb;
      return () => {
        if (callbacks.composing === cb) callbacks.composing = undefined;
      };
    },
    setBusy: record("setBusy"),
    showInputError: record("showInputError"),
    setAttachmentLimits: record("setAttachmentLimits"),
    restoreInput: record("restoreInput"),
    setThreads: record("setThreads"),
    onThreadRemove: record("onThreadRemove"),
    setFilePills: record("setFilePills"),
    onFileRemove: keep("onFileRemove", "fileRemove"),
    setInputAnchor: record("setInputAnchor"),
    dispose: record("dispose"),
  };
}

function makeRemote(): RemoteSurfaces & SideFake {
  const ops: LoggedOp[] = [];
  const callbacks: SideFake["callbacks"] = {};
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push({ op, args });
    };
  const keep = (op: string, key: keyof SideFake["callbacks"]) => (cb: unknown) => {
    ops.push({ op, args: [cb] });
    callbacks[key] = cb as never;
  };
  return {
    ops,
    inputOpen: false,
    callbacks,
    isInputOpen() {
      return this.inputOpen;
    },
    setWaiting: record("setWaiting"),
    setCommands: record("setCommands"),
    showCommandReply: record("showCommandReply"),
    onCommand: keep("onCommand", "command"),
    onCommandReplyClose: keep("onCommandReplyClose", "commandReplyClose"),
    beginSpeech: record("beginSpeech"),
    restoreSpeech: record("restoreSpeech"),
    pushSpeech: record("pushSpeech"),
    endSpeech: record("endSpeech"),
    finishSpeech: record("finishSpeech"),
    speechPlayback: record("speechPlayback"),
    hideSpeech: record("hideSpeech"),
    quoteUser: record("quoteUser"),
    quoteSignals: record("quoteSignals"),
    quoteTrigger: record("quoteTrigger"),
    settleQuote: record("settleQuote"),
    clearQuote: record("clearQuote"),
    summonInput: record("summonInput"),
    dismissInput: record("dismissInput"),
    handOverInput: record("handOverInput"),
    clearInput: record("clearInput"),
    // Registered once at creation, so it is kept rather than logged with the ops a test drives.
    onInputDraft(cb) {
      callbacks.inputDraft = cb;
    },
    setBusy: record("setBusy"),
    setName: record("setName"),
    setThingsAvailability: record("setThingsAvailability"),
    openThings: record("openThings"),
    showInputError: record("showInputError"),
    showSpeechActions: record("showSpeechActions"),
    setAttachmentLimits: record("setAttachmentLimits"),
    restoreInput: record("restoreInput"),
    setThreads: record("setThreads"),
    setFilePills: record("setFilePills"),
    onFileRemove: keep("onFileRemove", "fileRemove"),
    onSubmit: keep("onSubmit", "submit"),
    onStop: keep("onStop", "stop"),
    onComposingChange(cb) {
      callbacks.composing = cb;
      return () => {
        if (callbacks.composing === cb) callbacks.composing = undefined;
      };
    },
    onDock: record("onDock"),
    onOpenSettings: record("onOpenSettings"),
    onThingsPick: keep("onThingsPick", "thingsPick"),
    dispose: record("dispose"),
  };
}

describe("createSurfacesRouter", () => {
  let local: DraftSurfaces & SideFake;
  let remote: RemoteSurfaces & SideFake;
  let stream: RemoteSurfaces & SideFake;
  let mode: MessageWindowMode;
  let listeners: Array<(m: MessageWindowMode) => void>;
  let shown: boolean;
  let shownListeners: Array<(shown: boolean) => void>;
  let router: RoutedSurfaces;

  beforeEach(() => {
    local = makeLocal();
    remote = makeRemote();
    stream = makeRemote();
    mode = "docked";
    listeners = [];
    shown = false;
    shownListeners = [];
    router = createSurfacesRouter({
      local,
      remote,
      stream,
      getMode: () => (shown ? "docked" : mode),
      subscribeMode: (cb) => {
        listeners.push(cb);
        return () => {
          listeners = listeners.filter((l) => l !== cb);
        };
      },
      shown: {
        get: () => shown,
        subscribe: (cb) => {
          shownListeners.push(cb);
          return () => {
            shownListeners = shownListeners.filter((l) => l !== cb);
          };
        },
      },
    });
  });

  const setMode = (next: MessageWindowMode): void => {
    mode = next;
    for (const cb of listeners) cb(shown ? "docked" : next);
  };
  const setShown = (next: boolean): void => {
    shown = next;
    for (const cb of listeners) cb(shown ? "docked" : mode);
    for (const cb of shownListeners) cb(next);
  };
  const send = (op: string, args: unknown[]): void => {
    (router[op as keyof Surfaces] as (...a: unknown[]) => void)(...args);
  };

  it("hands the waiting cards to the pet surfaces and only their waiting flag to the message window", () => {
    setMode("popped");
    const frames = [
      {
        type: "ask" as const,
        ask: {
          ask_id: "a",
          questions: [{ id: "q1", prompt: "Run?", choices: [], text: true }],
        },
      },
    ];
    router.setAsks(frames);
    router.setAsks([]);
    expect(argsOf(local, "setAsks")).toEqual([[frames], [[]]]);
    expect(argsOf(remote, "setWaiting")).toEqual([[true], [false]]);
    expect(argsOf(stream, "setWaiting")).toEqual([]);
  });

  it("fans the command list to both windows and registers both input sources", () => {
    const commands = [{ name: "status", description: "Info", args: "" }];
    const cb = vi.fn(() => true);
    router.setCommands(commands);
    router.onCommand(cb);
    expect(argsOf(local, "setCommands")).toEqual([[commands]]);
    expect(argsOf(remote, "setCommands")).toEqual([[commands]]);
    for (const side of [local, remote]) side.callbacks.command!("status", "");
    expect(cb.mock.calls).toEqual([
      ["status", ""],
      ["status", ""],
    ]);
  });

  it.each([
    ["docked", "local"],
    ["popped", "remote"],
  ] as const)("shows a Command reply only where the input is (%s), and clears it on both", (m, where) => {
    setMode(m);
    const reply = { kind: "settled" as const, name: "status", text: "Ready" };
    const clear = { kind: "clear" as const };
    router.showCommandReply(reply);
    router.showCommandReply(clear);
    const [shownSide, otherSide] = where === "local" ? [local, remote] : [remote, local];
    const replyLog = [
      { op: "showCommandReply", args: [reply] },
      { op: "showCommandReply", args: [clear] },
    ];
    const clearLog = [{ op: "showCommandReply", args: [clear] }];
    // popping out itself leaves one hideSpeech on the abandoned pet side
    expect(shownSide.ops).toEqual(replyLog);
    expect(otherSide.ops).toEqual(
      m === "docked" ? clearLog : [{ op: "hideSpeech", args: [] }, ...clearLog],
    );
    expect(stream.ops).toEqual(clearLog);
  });

  it("fans commands to the stream and keeps replies on their issuing side across a mode change", () => {
    const commands = [{ name: "status", description: "Info", args: "" }];
    router.setCommands(commands);
    expect(argsOf(stream, "setCommands")).toEqual([[commands]]);
    const cb = vi
      .fn(() => true)
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    router.onCommand(cb);
    stream.callbacks.command!("status", "");
    expect(cb.mock.calls).toEqual([["status", ""]]);
    setShown(false);
    setMode("popped");
    const pending = { kind: "pending" as const, name: "status" };
    const settled = { kind: "settled" as const, name: "status", text: "OK" };
    router.showCommandReply(pending);
    local.callbacks.command!("status", "");
    router.showCommandReply(settled);
    router.showCommandReply({ kind: "clear" });
    const close = vi.fn();
    router.onCommandReplyClose(close);
    expect(argsOf(stream, "showCommandReply")).toEqual([[pending], [settled], [{ kind: "clear" }]]);
    expect(argsOf(local, "showCommandReply")).toEqual([[{ kind: "clear" }]]);
    expect(argsOf(remote, "showCommandReply")).toEqual([[{ kind: "clear" }]]);
    for (const side of [local, remote, stream]) side.callbacks.commandReplyClose!();
    expect(close.mock.calls).toEqual([[], [], []]);
  });

  type RouteSide = "local" | "remote" | "stream";
  const sides = (): Record<RouteSide, SideFake> => ({ local, remote, stream });
  const petRouting: Array<{
    op: string;
    args: unknown[];
    mode: MessageWindowMode;
    side: RouteSide;
  }> = [
    { op: "beginSpeech", args: [], mode: "docked", side: "local" },
    { op: "beginSpeech", args: [], mode: "popped", side: "remote" },
    { op: "pushSpeech", args: ["hi"], mode: "docked", side: "local" },
    { op: "pushSpeech", args: ["hi"], mode: "popped", side: "remote" },
    { op: "endSpeech", args: [{ defer: true }], mode: "docked", side: "local" },
    { op: "endSpeech", args: [{ defer: true }], mode: "popped", side: "remote" },
    { op: "finishSpeech", args: [], mode: "docked", side: "local" },
    { op: "finishSpeech", args: [], mode: "popped", side: "remote" },
    {
      op: "finishSpeech",
      args: [{ played: true, failed: false }],
      mode: "docked",
      side: "local",
    },
    {
      op: "finishSpeech",
      args: [{ played: false, failed: true }],
      mode: "popped",
      side: "remote",
    },
    {
      op: "speechPlayback",
      args: [{ sentence: 0, type: "start", durationMs: 900 }],
      mode: "docked",
      side: "local",
    },
    { op: "speechPlayback", args: [{ sentence: 0, type: "end" }], mode: "popped", side: "remote" },
    { op: "hideSpeech", args: [], mode: "docked", side: "local" },
    { op: "hideSpeech", args: [], mode: "popped", side: "remote" },
    {
      op: "showSpeechActions",
      args: [[{ label: "Retry", onClick: () => {} }]],
      mode: "docked",
      side: "local",
    },
    {
      op: "showSpeechActions",
      args: [[{ label: "Retry", onClick: () => {} }]],
      mode: "popped",
      side: "remote",
    },
    {
      op: "quoteUser",
      args: [{ text: "hi", via: "text", images: 0 }],
      mode: "docked",
      side: "local",
    },
    {
      op: "quoteUser",
      args: [{ text: "hi", via: "text", images: 0 }],
      mode: "popped",
      side: "remote",
    },
    {
      op: "quoteSignals",
      args: [[{ delivery: "urgent", source: "gh", text: "CI failed" }]],
      mode: "docked",
      side: "local",
    },
    {
      op: "quoteSignals",
      args: [[{ delivery: "urgent", source: "gh", text: "CI failed" }]],
      mode: "popped",
      side: "remote",
    },
    {
      op: "quoteTrigger",
      args: ["09:00 Morning greeting"],
      mode: "docked",
      side: "local",
    },
    {
      op: "quoteTrigger",
      args: ["Switched to Slack"],
      mode: "popped",
      side: "remote",
    },
    { op: "settleQuote", args: [], mode: "docked", side: "local" },
    { op: "settleQuote", args: [], mode: "popped", side: "remote" },
    { op: "clearQuote", args: [], mode: "docked", side: "local" },
    { op: "clearQuote", args: [], mode: "popped", side: "remote" },
    { op: "summonInput", args: [], mode: "docked", side: "local" },
    { op: "summonInput", args: [], mode: "popped", side: "remote" },
    { op: "dismissInput", args: [], mode: "docked", side: "local" },
    { op: "dismissInput", args: [], mode: "popped", side: "remote" },
    { op: "restoreInput", args: ["hi", []], mode: "docked", side: "local" },
    {
      op: "restoreInput",
      args: ["again", ["data:image/png;base64,AAAA"]],
      mode: "popped",
      side: "remote",
    },
    {
      op: "showInputError",
      args: ["no backend", { label: "Open Advanced", onClick: () => {} }],
      mode: "popped",
      side: "remote",
    },
  ];

  it.each(petRouting)("$op goes to the $side while $mode", ({ op, args, mode: m, side }) => {
    setMode(m);
    send(op, [...args]);
    const routed: LoggedOp = { op, args };
    // popping out itself leaves one hideSpeech on the abandoned pet side
    const flip: LoggedOp = { op: "hideSpeech", args: [] };
    const expected: Record<RouteSide, LoggedOp[]> =
      m === "docked"
        ? {
            local: side === "local" ? [routed] : [],
            remote: side === "remote" ? [routed] : [],
            stream: side === "stream" ? [routed] : [],
          }
        : {
            local: side === "local" ? [flip, routed] : [flip],
            remote: side === "remote" ? [routed] : [],
            stream: [],
          };
    const all = sides();
    for (const name of ["local", "remote", "stream"] as const) {
      expect(all[name].ops).toEqual(expected[name]);
    }
  });

  it("restores the parked line on the side its parking begin took and drops a restore the route left", () => {
    router.beginSpeech(undefined, { aside: true, parks: "new" });
    router.restoreSpeech();
    expect(argsOf(local, "restoreSpeech")).toEqual([[]]);

    router.beginSpeech(undefined, { aside: true, parks: "new" });
    setMode("popped");
    router.restoreSpeech();
    expect(argsOf(remote, "restoreSpeech")).toEqual([]);

    setShown(true);
    router.beginSpeech(undefined, { aside: true, parks: "new" });
    setShown(false);
    router.restoreSpeech();
    expect(argsOf(stream, "restoreSpeech")).toEqual([]);
  });

  it("records the parked side only on a new line of a break-off", () => {
    router.beginSpeech(undefined, { aside: true, parks: "keep" });
    router.restoreSpeech();
    expect(argsOf(local, "restoreSpeech")).toEqual([]);

    router.beginSpeech(undefined, { aside: true, parks: "new" });
    router.restoreSpeech();
    expect(argsOf(local, "restoreSpeech")).toEqual([[]]);
  });

  it.each([
    "docked",
    "popped",
  ] as const)("sends nothing but busy to the stream while the unified window is not shown (%s)", (m) => {
    setMode(m);
    const identity = { turn_id: "7", event_name: "user.text_submitted" };
    router.beginSpeech(identity);
    router.pushSpeech("Hello", identity);
    router.endSpeech({ defer: true }, identity);
    router.quoteUser({ text: "hi", via: "text", images: 0 });
    router.summonInput();
    router.setBusy(true);
    expect(stream.ops).toEqual([{ op: "setBusy", args: [true] }]);
  });

  it("fans busy to every side in either mode, including a turn that flips sides mid-way", () => {
    router.setBusy(true);
    setMode("popped");
    router.setBusy(false);
    for (const side of [local, remote, stream]) {
      expect(argsOf(side, "setBusy")).toEqual([[true], [false]]);
    }
  });

  it("fans the attachment limits to both sides and not the stream", () => {
    router.setAttachmentLimits(LIMITS);
    const limitsLog = [{ op: "setAttachmentLimits", args: [LIMITS] }];
    expect(local.ops).toEqual(limitsLog);
    expect(remote.ops).toEqual(limitsLog);
    expect(stream.ops).toEqual([]);
  });

  it("hands Retry to the pet-side input and withholds it from the unified composer", () => {
    setMode("popped");
    router.showInputError("no response", "retry");
    setShown(true);
    router.showInputError("no response", "retry");
    // popping out and showing the unified window each leave one hideSpeech on the pet sides
    expect(local.ops).toEqual([
      { op: "hideSpeech", args: [] },
      { op: "hideSpeech", args: [] },
      { op: "takeDraft", args: [] },
    ]);
    expect(remote.ops).toEqual([
      { op: "showInputError", args: ["no response", "retry"] },
      { op: "hideSpeech", args: [] },
      { op: "clearInput", args: [] },
    ]);
    expect(stream.ops).toEqual([{ op: "showInputError", args: ["no response", undefined] }]);
  });

  it("keeps the tool ops, the anchor, the element and dispose local in both modes", () => {
    setMode("popped");
    router.showTool("web_search");
    router.finishTool();
    router.hideTool();
    router.setInputAnchor(120);
    router.dispose();
    expect(local.ops).toEqual([
      { op: "hideSpeech", args: [] },
      { op: "showTool", args: ["web_search"] },
      { op: "finishTool", args: [] },
      { op: "hideTool", args: [] },
      { op: "setInputAnchor", args: [120] },
      { op: "dispose", args: [] },
    ]);
    expect(remote.ops).toEqual([{ op: "dispose", args: [] }]);
    expect(stream.ops).toEqual([]);
    expect(router.el).toBe(local.el);
  });

  it.each([
    ["docked", false, ["local.summonInput", "openHere"]],
    ["popped", false, ["remote.summonInput", "remote.openThings"]],
    ["popped", true, ["stream.summonInput"]],
  ] as const)("opens Things to do beside the input her chat uses while %s, the unified window shown: %s", (side, on, calls) => {
    setMode(side);
    setShown(on);
    for (const surface of [local, remote, stream]) surface.ops.length = 0;
    const seen: string[] = [];

    router.summonThings(() => seen.push("openHere"));

    const named = { local, remote, stream };
    for (const [name, { ops }] of Object.entries(named))
      seen.unshift(...ops.map(({ op }) => `${name}.${op}`));
    expect(seen).toEqual(calls);
  });

  it("reads isInputOpen from the side the mode names", () => {
    local.inputOpen = true;
    expect(router.isInputOpen()).toBe(true);
    setMode("popped");
    expect(router.isInputOpen()).toBe(false);
    remote.inputOpen = true;
    expect(router.isInputOpen()).toBe(true);
  });

  it.each([
    {
      name: "hides the bubble on the side being left and carries nothing while its input is closed",
      from: "docked",
      to: "popped",
      open: false,
      leftNames: ["hideSpeech"],
      enteredNames: [],
    },
    {
      name: "carries an open input over to the side being entered",
      from: "docked",
      to: "popped",
      open: true,
      // the draft leaves its window before the input closes
      leftNames: ["hideSpeech", "takeDraft", "dismissInput"],
      enteredNames: ["summonInput"],
    },
    {
      name: "carries an open input back when the window docks",
      from: "popped",
      to: "docked",
      open: true,
      // the setup flip to popped already left one hideSpeech on the pet side
      leftNames: ["hideSpeech", "handOverInput"],
      enteredNames: ["hideSpeech", "summonInput"],
    },
    {
      name: "leaves both sides alone when a notification carries the same mode",
      from: "docked",
      to: "docked",
      open: false,
      leftNames: [],
      enteredNames: [],
      quiet: ["local", "remote"],
    },
  ] as const)("$name", ({ from, to, open, leftNames, enteredNames, quiet }) => {
    setMode(from);
    const leftSide = from === "popped" ? remote : local;
    const enteredSide = to === "popped" ? remote : local;
    leftSide.inputOpen = open;
    setMode(to);
    expect(leftSide.ops.map((entry) => entry.op)).toEqual([...leftNames]);
    expect(enteredSide.ops.map((entry) => entry.op)).toEqual([...enteredNames]);
    for (const sideName of quiet ?? []) expect(sides()[sideName].ops).toEqual([]);
  });

  it("fires submit and stop callbacks from whichever side fired them", () => {
    const submitted = vi.fn();
    const stopped = vi.fn();
    router.onSubmit(submitted);
    router.onStop(stopped);
    local.callbacks.submit!("from pet", [], []);
    remote.callbacks.submit!("from message", ["data:x"], []);
    local.callbacks.stop!();
    remote.callbacks.stop!();
    expect(submitted.mock.calls).toEqual([
      ["from pet", [], [], undefined, []],
      ["from message", ["data:x"], [], undefined, []],
    ]);
    expect(stopped.mock.calls).toEqual([[], []]);
  });

  describe("the send gate", () => {
    type GateResult = { ok: true; files: AttachedFile[] } | { ok: false; message: string };
    type Gate = () => Promise<GateResult> | null;
    const FILES: AttachedFile[] = [{ kind: "file", path: "/Users/me/notes.md" }];

    /** A gate whose each call parks until the test resolves it. */
    function deferredGate(): { gate: Gate; calls: Array<(result: GateResult) => void> } {
      const calls: Array<(result: GateResult) => void> = [];
      return {
        gate: () => new Promise<GateResult>((resolve) => calls.push(resolve)),
        calls,
      };
    }

    const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

    it("waits for the gate on either side and hands the handler the files it activated", async () => {
      setLocale("en");
      const submitted = vi.fn();
      router.onSubmit(submitted);
      const { gate, calls } = deferredGate();
      router.setSubmitGate(gate);

      local.callbacks.submit!("from pet", [], []);
      expect(submitted).not.toHaveBeenCalled();
      calls[0]!({ ok: true, files: FILES });
      await flush();
      expect(submitted).toHaveBeenLastCalledWith("from pet", [], [], undefined, FILES);

      remote.callbacks.submit!("from message", ["data:x"], []);
      expect(submitted).toHaveBeenCalledTimes(1);
      calls[1]!({ ok: true, files: FILES });
      await flush();
      expect(submitted).toHaveBeenLastCalledWith("from message", ["data:x"], [], undefined, FILES);
    });

    it("holds a second submit behind one waiting on activation, so no send overtakes it", async () => {
      const seen: string[] = [];
      router.onSubmit((text) => {
        seen.push(text);
      });
      const { gate, calls } = deferredGate();
      router.setSubmitGate(gate);

      local.callbacks.submit!("first", [], []);
      local.callbacks.submit!("second", [], []);
      expect(calls).toHaveLength(1);
      expect(seen).toEqual([]);

      calls[0]!({ ok: true, files: [] });
      await flush();
      expect(seen).toEqual(["first"]);

      calls[1]!({ ok: true, files: [] });
      await flush();
      expect(seen).toEqual(["first", "second"]);
    });

    it("shows a refused activation on the side that sent and puts its Skill command back", async () => {
      setLocale("en");
      const submitted = vi.fn();
      router.onSubmit(submitted);
      const skill: SkillCall = { name: "herdr", pluginId: "herdr", args: "watch the build" };
      router.setSubmitGate(async () => ({ ok: false, message: "A dropped file is gone." }));

      remote.callbacks.submit!("watch the build", ["data:x"], [], skill);
      await flush();

      expect(submitted).not.toHaveBeenCalled();
      expect(argsOf(remote, "showInputError")).toEqual([["A dropped file is gone."]]);
      expect(argsOf(remote, "restoreInput")).toEqual([
        ["/herdr:herdr watch the build", ["data:x"]],
      ]);
      expect(argsOf(local, "restoreInput")).toEqual([]);
    });

    it("treats a rejected gate as a failed activation and restores the text", async () => {
      setLocale("en");
      router.onSubmit(vi.fn());
      router.setSubmitGate(() => Promise.reject(new Error("boom")));

      local.callbacks.submit!("hello", [], []);
      await flush();

      expect(argsOf(local, "showInputError")).toEqual([
        ["A dropped file is no longer attached. Send again."],
      ]);
      expect(argsOf(local, "restoreInput")).toEqual([["hello", []]]);
    });

    it("runs the handler at once with no files when the gate has nothing to activate", () => {
      const submitted = vi.fn();
      router.onSubmit(submitted);
      router.setSubmitGate(() => null);

      local.callbacks.submit!("now", [], []);

      expect(submitted).toHaveBeenCalledExactlyOnceWith("now", [], [], undefined, []);
    });
  });

  it("stops listening for mode changes once disposed", () => {
    router.dispose();
    setMode("popped");
    expect(local.ops).toEqual([{ op: "dispose", args: [] }]);
    expect(remote.ops).toEqual([{ op: "dispose", args: [] }]);
  });

  describe("while the unified window shows", () => {
    const identity = { turn_id: "7", event_name: "user.text_submitted" };

    const closeActions = [{ label: "Open Connection", onClick: () => {} }];
    const lineKinds: Array<{
      kind: string;
      begin: Parameters<Surfaces["beginSpeech"]>;
      line: string;
      actions: typeof closeActions | null;
      local: LoggedOp[];
      remote: LoggedOp[];
      stream: LoggedOp[];
    }> = [
      {
        kind: "aside",
        begin: [undefined, { aside: true }],
        line: "Wait.",
        actions: null,
        local: [
          { op: "hideSpeech", args: [] },
          { op: "takeDraft", args: [] },
        ],
        remote: [
          { op: "hideSpeech", args: [] },
          { op: "clearInput", args: [] },
        ],
        stream: [
          { op: "beginSpeech", args: [undefined, { aside: true }] },
          { op: "pushSpeech", args: ["Wait."] },
          { op: "endSpeech", args: [] },
        ],
      },
      {
        kind: "notice",
        begin: [],
        line: "Connect a backend first.",
        actions: closeActions,
        local: [
          { op: "hideSpeech", args: [] },
          { op: "takeDraft", args: [] },
          { op: "beginSpeech", args: [] },
          { op: "pushSpeech", args: ["Connect a backend first."] },
          { op: "showSpeechActions", args: [closeActions] },
          { op: "endSpeech", args: [] },
        ],
        remote: [
          { op: "hideSpeech", args: [] },
          { op: "clearInput", args: [] },
        ],
        stream: [],
      },
    ];
    it.each(lineKinds)("routes a $kind while the unified window shows", ({
      begin,
      line,
      actions,
      local: localLog,
      remote: remoteLog,
      stream: streamLog,
    }) => {
      setShown(true);
      router.beginSpeech(...begin);
      router.pushSpeech(line);
      if (actions) router.showSpeechActions(actions);
      router.endSpeech();
      expect(local.ops).toEqual(localLog);
      expect(remote.ops).toEqual(remoteLog);
      expect(stream.ops).toEqual(streamLog);
    });

    it("sends a turn's line to the stream only", () => {
      setShown(true);
      router.beginSpeech(identity);
      router.pushSpeech("Hello", identity);
      router.endSpeech({ defer: true }, identity);
      router.finishSpeech();
      router.hideSpeech();
      expect(stream.ops).toEqual([
        { op: "beginSpeech", args: [identity] },
        { op: "pushSpeech", args: ["Hello", identity] },
        { op: "endSpeech", args: [{ defer: true }, identity] },
        { op: "finishSpeech", args: [] },
        { op: "hideSpeech", args: [] },
      ]);
      // showing the unified window leaves one hideSpeech and one discard on each pet side
      expect(local.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "takeDraft", args: [] },
      ]);
      expect(remote.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "clearInput", args: [] },
      ]);
    });

    it.each([
      { op: "quoteUser", args: [{ text: "hi", via: "text", images: 0, mention: "everyone" }] },
      {
        op: "quoteSignals",
        args: [[{ delivery: "urgent", source: "ci", text: "Build failed" }]],
      },
      { op: "quoteTrigger", args: ["First time today"] },
      { op: "settleQuote", args: [] },
      { op: "clearQuote", args: [] },
    ] as const)("sends $op to the stream while the unified window shows", ({ op, args }) => {
      setShown(true);
      send(op, [...args]);
      expect(argsOf(stream, op)).toEqual([[...args]]);
      for (const side of [local, remote]) expect(argsOf(side, op)).toEqual([]);
    });

    it("summons the unified composer, reports it open, and shows its errors and restores a failed send there", () => {
      setShown(true);
      router.summonInput();
      router.showInputError("Could not reach the backend");
      router.dismissInput();
      router.restoreInput("hi", []);
      expect(stream.ops).toEqual([
        { op: "summonInput", args: [] },
        { op: "showInputError", args: ["Could not reach the backend", undefined] },
        { op: "restoreInput", args: ["hi", []] },
      ]);
      expect(router.isInputOpen()).toBe(true);
      // showing the unified window itself leaves one hideSpeech and one discard on each pet side
      expect(local.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "takeDraft", args: [] },
      ]);
      expect(remote.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "clearInput", args: [] },
      ]);
    });

    it("hides both bubbles and closes the open input when it starts showing", () => {
      local.inputOpen = true;
      setShown(true);
      expect(local.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "takeDraft", args: [] },
        { op: "dismissInput", args: [] },
      ]);
      expect(remote.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "clearInput", args: [] },
      ]);
      expect(stream.ops).toEqual([]);
    });

    it("drops the rest of a line begun on the character's bubble once it starts showing", () => {
      router.beginSpeech(identity);
      router.pushSpeech("hello ", identity);
      setShown(true);
      router.pushSpeech("world", identity);
      router.endSpeech({ defer: true }, identity);
      expect(local.ops).toEqual([
        { op: "beginSpeech", args: [identity] },
        { op: "pushSpeech", args: ["hello ", identity] },
        { op: "hideSpeech", args: [] },
        { op: "takeDraft", args: [] },
      ]);
      expect(remote.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "clearInput", args: [] },
      ]);
      expect(stream.ops).toEqual([]);
    });

    it("keeps a line begun on the stream there until its end once it stops showing", () => {
      setShown(true);
      router.beginSpeech(identity);
      router.pushSpeech("hello ", identity);
      setShown(false);
      router.pushSpeech("world", identity);
      router.endSpeech({ defer: true }, identity);
      router.finishSpeech();
      // showing the unified window leaves one hideSpeech and one discard on each pet side
      expect(local.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "takeDraft", args: [] },
      ]);
      expect(remote.ops).toEqual([
        { op: "hideSpeech", args: [] },
        { op: "clearInput", args: [] },
      ]);
      expect(stream.ops).toEqual([
        { op: "beginSpeech", args: [identity] },
        { op: "pushSpeech", args: ["hello ", identity] },
        { op: "pushSpeech", args: ["world", identity] },
        { op: "endSpeech", args: [{ defer: true }, identity] },
        { op: "finishSpeech", args: [] },
      ]);
    });
  });
});

function createFakeTransport(): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  return {
    emit(name, payload) {
      for (const cb of [...(listeners.get(name) ?? [])]) cb(payload);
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

describe("createSurfacesRouter over the message bridge", () => {
  let disposers: Array<() => void>;

  beforeEach(() => {
    disposers = [];
  });

  afterEach(() => {
    for (const dispose of disposers) dispose();
  });

  /** A summon lands after focusWindow's microtask and the reveal's animation frame. */
  const settle = async (): Promise<void> => {
    await Promise.resolve();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  };

  function setup(initial: MessageWindowMode) {
    const transport = createFakeTransport();
    const petBridge = createMessageBridge(transport, { windowKind: "pet" });
    const messageBridge = createMessageBridge(transport, { windowKind: "message" });
    let mode = initial;
    let shownNow = false;
    const listeners: Array<(m: MessageWindowMode) => void> = [];
    const shownListeners: Array<(shown: boolean) => void> = [];
    const pet = createSurfaces({ tool: noTool, mount: document.createElement("div") });
    const router = createSurfacesRouter({
      local: pet,
      remote: createRemoteSurfaces(petBridge),
      stream: makeRemote(),
      getMode: () => mode,
      subscribeMode: (cb) => {
        listeners.push(cb);
        return () => {};
      },
      shown: {
        get: () => shownNow,
        subscribe: (cb) => {
          shownListeners.push(cb);
          return () => {};
        },
      },
    });
    disposers.push(router.dispose, pet.dispose, petBridge.dispose, messageBridge.dispose);

    const setMode = (next: MessageWindowMode): void => {
      mode = next;
      for (const cb of listeners) cb(next);
    };
    const setShown = (next: boolean): void => {
      shownNow = next;
      for (const cb of shownListeners) cb(next);
    };

    /** The message window's surfaces and plate, wired to the bridge as its bootstrap does. */
    const mountMessageWindow = () => {
      const surfaces = createSurfaces({
        tool: noTool,
        mount: document.createElement("div"),
        onInputOpenChange: (open) => messageBridge.emitControl({ op: "input-open", open }),
      });
      surfaces.onSubmit((text, images, threads) =>
        messageBridge.emitControl({ op: "submit", text, images, threads }),
      );
      const plate = createMessagePlate({
        mount: surfaces.el,
        onDock: () => {},
        startDragging: () => {},
      });
      wireMessageSurfaceOps({
        bridge: messageBridge,
        surfaces: withPlateState(plate, surfaces),
        plate,
        name: { set() {} },
        things: null,
      });
      disposers.push(plate.dispose, surfaces.dispose);
      messageBridge.emitControl({ op: "ready" });

      const form = surfaces.el.querySelector(".yui-input") as HTMLFormElement;
      return {
        plate,
        form,
        field: surfaces.el.querySelector(".yui-input__field") as HTMLTextAreaElement,
        attachBtn: surfaces.el.querySelector(".yui-input__attach") as HTMLButtonElement,
      };
    };

    return { router, pet, setMode, setShown, mountMessageWindow, messageBridge };
  }

  it("carries a line to the message window while popped", () => {
    const { router, messageBridge } = setup("popped");
    const ops = vi.fn();
    messageBridge.onSurface(ops);

    router.beginSpeech();

    expect(ops.mock.calls).toEqual([[{ op: "begin" }]]);
  });

  it("unlocks the message window when a turn started popped ends while docked", () => {
    const { router, setMode, mountMessageWindow } = setup("popped");
    const messageWindow = mountMessageWindow();
    const submitted = vi.fn();
    router.onSubmit(submitted);

    router.setBusy(true);
    setMode("docked");
    router.setBusy(false);
    setMode("popped");

    expect(messageWindow.plate.el.dataset.state).toBe("idle");
    expect(messageWindow.form.classList.contains("is-running")).toBe(false);
    messageWindow.field.value = "hi";
    messageWindow.form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(submitted).toHaveBeenCalledWith("hi", [], [], undefined, []);
  });

  it("shows thinking when the window pops out during a turn started docked", () => {
    const { router, setMode, mountMessageWindow } = setup("docked");
    const messageWindow = mountMessageWindow();

    router.setBusy(true);
    setMode("popped");

    expect(messageWindow.plate.el.dataset.state).toBe("thinking");
    expect(messageWindow.form.classList.contains("is-running")).toBe(true);
  });

  it("brings a window created after a docked start up to date on the limits and busy", () => {
    const { router, setMode, mountMessageWindow } = setup("docked");
    router.setAttachmentLimits(LIMITS);
    router.setBusy(true);
    setMode("popped");

    const messageWindow = mountMessageWindow();

    expect(messageWindow.attachBtn.disabled).toBe(false);
    expect(messageWindow.plate.el.dataset.state).toBe("thinking");
    expect(messageWindow.form.classList.contains("is-running")).toBe(true);
  });

  it("moves an open pet draft into a message window that mounts after the pop-out", async () => {
    const { router, pet, setMode, mountMessageWindow } = setup("docked");
    router.setAttachmentLimits(LIMITS);
    router.summonInput();
    await settle();
    router.restoreInput("안녕", ["data:image/png;base64,AAA"]);

    setMode("popped");
    const messageWindow = mountMessageWindow();
    await settle();

    const petForm = pet.el.querySelector(".yui-input") as HTMLFormElement;
    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({
      message: [messageWindow.form.classList.contains("is-open"), messageWindow.field.value],
      messageChips: messageWindow.form.querySelectorAll(".yui-input__tray .yui-chip").length,
      pet: [petForm.classList.contains("is-open"), petField.value],
      petChips: petForm.querySelectorAll(".yui-input__tray .yui-chip").length,
    }).toEqual({ message: [true, "안녕"], messageChips: 1, pet: [false, ""], petChips: 0 });
  });

  it("hands an open message draft back to the pet input on a dock", async () => {
    const { router, pet, setMode, mountMessageWindow } = setup("docked");
    router.summonInput();
    await settle();
    router.restoreInput("old", []);
    router.dismissInput();
    setMode("popped");
    const messageWindow = mountMessageWindow();
    router.summonInput();
    await settle();
    router.restoreInput("abc", []);

    setMode("docked");
    await settle();

    const petForm = pet.el.querySelector(".yui-input") as HTMLFormElement;
    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({
      pet: [petForm.classList.contains("is-open"), petField.value],
      message: [messageWindow.form.classList.contains("is-open"), messageWindow.field.value],
    }).toEqual({ pet: [true, "abc"], message: [false, ""] });
  });

  it("keeps the draft when the message input is summoned again while open and the window docks", async () => {
    const { router, pet, setMode, mountMessageWindow } = setup("popped");
    const messageWindow = mountMessageWindow();
    router.summonInput();
    await settle();
    // The second summon finds the input open, so the message window reports no new open state.
    router.summonInput();
    await settle();
    router.restoreInput("abc", []);

    setMode("docked");
    await settle();

    const petForm = pet.el.querySelector(".yui-input") as HTMLFormElement;
    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({
      message: [messageWindow.form.classList.contains("is-open"), messageWindow.field.value],
      pet: [petForm.classList.contains("is-open"), petField.value],
    }).toEqual({ message: [false, ""], pet: [true, "abc"] });
  });

  it("leaves a closed message draft in its window on a dock", async () => {
    const { router, pet, setMode, mountMessageWindow } = setup("popped");
    const messageWindow = mountMessageWindow();
    router.summonInput();
    await settle();
    router.restoreInput("y", []);
    router.dismissInput();
    // The fade's end is what reports the input closed back to the pet window.
    const end = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(end, "propertyName", { value: "opacity" });
    messageWindow.form.dispatchEvent(end);

    setMode("docked");
    await settle();

    const petForm = pet.el.querySelector(".yui-input") as HTMLFormElement;
    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({
      message: [messageWindow.form.hidden, messageWindow.field.value],
      pet: [petForm.classList.contains("is-open"), petField.value],
    }).toEqual({ message: [true, "y"], pet: [false, ""] });
  });

  it("keeps the message window's draft when a pop-out carries only Thread chips", async () => {
    const { router, pet, setMode, mountMessageWindow } = setup("popped");
    const messageWindow = mountMessageWindow();
    router.summonInput();
    await settle();
    router.restoreInput("y", []);
    router.dismissInput();
    const end = new Event("transitionend") as TransitionEvent & { propertyName: string };
    Object.defineProperty(end, "propertyName", { value: "opacity" });
    messageWindow.form.dispatchEvent(end);
    setMode("docked");
    router.setThreads([{ id: "t1", source: "github", title: "PR 12" }]);
    router.summonInput();
    await settle();

    setMode("popped");
    await settle();

    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({
      message: [messageWindow.form.classList.contains("is-open"), messageWindow.field.value],
      pet: petField.value,
    }).toEqual({ message: [true, "y"], pet: "" });
  });

  it("empties both drafts when the unified chat window shows", async () => {
    const { router, pet, setMode, setShown, mountMessageWindow } = setup("popped");
    const messageWindow = mountMessageWindow();
    router.summonInput();
    await settle();
    router.restoreInput("y", []);
    router.dismissInput();
    setMode("docked");
    router.summonInput();
    await settle();
    router.restoreInput("x", []);

    setShown(true);

    const petField = pet.el.querySelector(".yui-input__field") as HTMLTextAreaElement;
    expect({ pet: petField.value, message: messageWindow.field.value }).toEqual({
      pet: "",
      message: "",
    });
  });
});

it.each([
  "pet",
  "message",
] as const)("closing the %s reply clears both windows and late-window replay", (source) => {
  const transport = createFakeTransport();
  const petBridge = createMessageBridge(transport, { windowKind: "pet" });
  const messageBridge = createMessageBridge(transport, { windowKind: "message" });
  const local = createSurfaces({ tool: noTool, mount: document.createElement("div") });
  const message = createSurfaces({ tool: noTool, mount: document.createElement("div") });
  const remote = createRemoteSurfaces(petBridge);
  const router = createSurfacesRouter({
    local,
    remote,
    stream: makeRemote(),
    getMode: () => "docked",
    subscribeMode: () => () => {},
    shown: { get: () => false, subscribe: () => () => {} },
  });
  const off = wireBackendCommands({
    surfaces: router,
    isBusy: () => false,
    socket: {
      getCommands: () => [],
      onCommands: () => () => {},
      onCommandReply: () => () => {},
      onState: () => () => {},
      sendCommand: () => true,
    },
  });
  wireMessageSurfaceOps({
    bridge: messageBridge,
    surfaces: message,
    plate: { setWaiting() {} },
    name: { set() {} },
    things: null,
  });
  const card = (s: Surfaces) => s.el.querySelector<HTMLElement>(".yui-cmd-reply")!;
  let late: DraftSurfaces | undefined;
  try {
    router.showCommandReply({ kind: "settled", name: "status", text: "Ready" });
    const clicked = source === "pet" ? local : message;
    clicked.el.querySelector<HTMLButtonElement>(".yui-cmd-reply__close")!.click();
    expect([card(local).hidden, card(message).hidden]).toEqual([true, true]);
    late = createSurfaces({ tool: noTool, mount: document.createElement("div") });
    wireMessageSurfaceOps({
      bridge: messageBridge,
      surfaces: late,
      plate: { setWaiting() {} },
      name: { set() {} },
      things: null,
    });
    messageBridge.emitControl({ op: "ready" });
    expect(card(late).hidden).toBe(true);
  } finally {
    off();
    router.dispose();
    message.dispose();
    late?.dispose();
    petBridge.dispose();
    messageBridge.dispose();
  }
});

it.each(["settled", "clear"] as const)("drops the recorded command side on %s", (kind) => {
  const local = makeLocal();
  const remote = makeRemote();
  const stream = makeRemote();
  const router = createSurfacesRouter({
    local,
    remote,
    stream,
    getMode: () => "docked",
    subscribeMode: () => () => {},
    shown: { get: () => false, subscribe: () => () => {} },
  });
  try {
    router.onCommand(() => true);
    stream.callbacks.command!("status", "");
    const pending = { kind: "pending" as const, name: "status" };
    router.showCommandReply(pending);
    router.showCommandReply(kind === "clear" ? { kind } : { kind, name: "status", text: "Done" });
    router.showCommandReply({ kind: "settled", name: "status", text: "Local" });
    const localReply = { kind: "settled", name: "status", text: "Local" };
    expect(argsOf(local, "showCommandReply")).toEqual(
      kind === "clear" ? [[{ kind: "clear" }], [localReply]] : [[localReply]],
    );
    expect(argsOf(remote, "showCommandReply")).toEqual(
      kind === "clear" ? [[{ kind: "clear" }]] : [],
    );
    expect(argsOf(stream, "showCommandReply")).toEqual(
      kind === "clear"
        ? [[pending], [{ kind: "clear" }]]
        : [[pending], [{ kind: "settled", name: "status", text: "Done" }]],
    );
  } finally {
    router.dispose();
  }
});

it.each([
  "busy",
  "pending",
])("shows a unified %s refusal on the issuing side and preserves an earlier pending command", (state) => {
  const local = makeLocal();
  const remote = makeRemote();
  const stream = makeRemote();
  const router = createSurfacesRouter({
    local,
    remote,
    stream,
    getMode: () => "docked",
    subscribeMode: () => () => {},
    shown: { get: () => true, subscribe: () => () => {} },
  });
  let reply!: (frame: CommandReplyFrame) => void;
  let id = "";
  const off = wireBackendCommands({
    surfaces: router,
    isBusy: () => state === "busy",
    socket: {
      getCommands: () => [],
      onCommands: () => () => {},
      onState: () => () => {},
      onCommandReply: (cb) => {
        reply = cb;
        return () => {};
      },
      sendCommand: (frame) => {
        id = frame.id;
        return true;
      },
    },
  });
  try {
    if (state === "pending") local.callbacks.command!("status", "");
    expect(stream.callbacks.command!("status", "")).toBe(false);
    expect(argsOf(stream, "showCommandReply")).toEqual([
      [{ kind: "settled", name: "status", text: "Not run: a reply is still in progress." }],
    ]);
    if (state === "pending") {
      reply({ type: "command_reply", id, text: "Original" });
      expect(argsOf(local, "showCommandReply")).toEqual([
        [{ kind: "pending", name: "status" }],
        [{ kind: "settled", name: "status", text: "Original" }],
      ]);
    } else {
      expect(argsOf(local, "showCommandReply")).toEqual([]);
    }
    expect(argsOf(remote, "showCommandReply")).toEqual([]);
  } finally {
    off();
    router.dispose();
  }
});

describe("createSurfacesRouter — composing", () => {
  let local: DraftSurfaces & SideFake;
  let remote: RemoteSurfaces & SideFake;
  let stream: RemoteSurfaces & SideFake;
  let mode: MessageWindowMode;
  let listeners: Array<(m: MessageWindowMode) => void>;
  let shown: boolean;
  let shownListeners: Array<(shown: boolean) => void>;
  let router: RoutedSurfaces;

  beforeEach(() => {
    local = makeLocal();
    remote = makeRemote();
    stream = makeRemote();
    mode = "docked";
    listeners = [];
    shown = false;
    shownListeners = [];
    router = createSurfacesRouter({
      local,
      remote,
      stream,
      getMode: () => (shown ? "docked" : mode),
      subscribeMode: (cb) => {
        listeners.push(cb);
        return () => {
          listeners = listeners.filter((l) => l !== cb);
        };
      },
      shown: {
        get: () => shown,
        subscribe: (cb) => {
          shownListeners.push(cb);
          return () => {
            shownListeners = shownListeners.filter((l) => l !== cb);
          };
        },
      },
    });
  });

  const setMode = (next: MessageWindowMode): void => {
    mode = next;
    for (const cb of listeners) cb(shown ? "docked" : next);
  };
  const setShown = (next: boolean): void => {
    shown = next;
    for (const cb of listeners) cb(shown ? "docked" : mode);
    for (const cb of shownListeners) cb(next);
  };
  const listen = (): boolean[] => {
    const seen: boolean[] = [];
    expect(typeof router.onComposingChange).toBe("function");
    router.onComposingChange((on) => seen.push(on));
    return seen;
  };

  it("accepts composing only from the side the live route names", () => {
    const seen = listen();
    local.callbacks.composing!(true);
    remote.callbacks.composing!(false);
    expect(seen).toEqual([true]);

    setMode("popped");
    expect(seen).toEqual([true, false]);
    remote.callbacks.composing!(true);
    local.callbacks.composing!(false);
    expect(seen).toEqual([true, false, true]);

    setShown(true);
    expect(seen).toEqual([true, false, true, false]);
    stream.callbacks.composing!(true);
    remote.callbacks.composing!(false);
    expect(seen).toEqual([true, false, true, false, true]);
  });

  it.each([
    ["pop-out", () => setMode("popped"), "local" as const],
    ["dock", () => setMode("docked"), "remote" as const],
    ["opening the unified window", () => setShown(true), "local" as const],
  ])("emits false on %s while composing", (_name, change, start) => {
    if (start === "remote") setMode("popped");
    const seen = listen();
    (start === "remote" ? remote : local).callbacks.composing!(true);
    change();
    expect(seen).toEqual([true, false]);
  });
});
