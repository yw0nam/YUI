import { describe, expect, it, vi } from "vitest";
import { guardrailsFixture } from "../../../config/load-test-helpers";
import type { MessageBridge, MessageControlOp } from "./message-bridge";
import { createRemoteSurfaces } from "./message-remote";
import type { ThingsPick } from "./things";

/** The caps configs/guardrails.json delivers through setAttachmentLimits. */
const LIMITS = guardrailsFixture().attachments;

it("replays only the waiting flag, commands, the command reply, the limits, the name, busy and the Things to do availability on ready, in that order", () => {
  let control!: (op: MessageControlOp) => void;
  const bridge = {
    emitSurface: vi.fn(),
    onControl: (cb: typeof control) => {
      control = cb;
      return () => {};
    },
  } as unknown as MessageBridge;
  const remote = createRemoteSurfaces(bridge);
  control({ op: "ready" });
  expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([[{ op: "busy", busy: false }]]);

  const commands = [{ name: "status", description: "Info", args: "" }];
  const reply = { kind: "pending" as const, name: "status" };
  remote.pushSpeech("a");
  remote.restoreInput("hi", []);
  remote.setWaiting(true);
  remote.setCommands(commands);
  remote.showCommandReply(reply);
  remote.setAttachmentLimits(LIMITS);
  remote.setName("Yui");
  remote.setBusy(true);
  remote.setThingsAvailability("agent");
  vi.mocked(bridge.emitSurface).mockClear();
  control({ op: "ready" });

  expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([
    [{ op: "waiting", waiting: true }],
    [{ op: "commands", commands }],
    [{ op: "command-reply", reply }],
    [{ op: "attachment-limits", limits: LIMITS }],
    [{ op: "name", name: "Yui" }],
    [{ op: "busy", busy: true }],
    [{ op: "things-availability", value: "agent" }],
  ]);
});

it.each([
  { kind: "pending" as const, name: "status" },
  { kind: "settled" as const, name: "status", text: "OK" },
])("restates commands and the last reply on ready: %j", (reply) => {
  let control!: (op: MessageControlOp) => void;
  const bridge = {
    emitSurface: vi.fn(),
    onControl: (cb: typeof control) => {
      control = cb;
      return () => {};
    },
  } as unknown as MessageBridge;
  const remote = createRemoteSurfaces(bridge);
  const commands = [{ name: "status", description: "Info", args: "" }];
  const run = vi.fn();
  remote.onCommand(run);
  remote.setCommands(commands);
  remote.showCommandReply(reply);
  vi.mocked(bridge.emitSurface).mockClear();
  control({ op: "ready" });
  expect(bridge.emitSurface).toHaveBeenCalledWith({ op: "commands", commands });
  expect(bridge.emitSurface).toHaveBeenCalledWith({ op: "command-reply", reply });
  control({ op: "command", name: "status", args: "" });
  expect(run).toHaveBeenCalledWith("status", "");
  remote.dispose();
});

describe("the streamed sentences", () => {
  function setup() {
    let control!: (op: MessageControlOp) => void;
    const bridge = {
      emitSurface: vi.fn(),
      onControl: (cb: (op: MessageControlOp) => void) => {
        control = cb;
        return () => {};
      },
    } as unknown as MessageBridge;
    const remote = createRemoteSurfaces(bridge);
    return { bridge, remote, ready: () => control({ op: "ready" }) };
  }

  it("sends each sentence as its own push, with the number the voice gave it", () => {
    const { bridge, remote } = setup();
    remote.pushSpeech("One.", undefined, 0);
    remote.pushSpeech(" Two.", undefined, 1);

    expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([
      [{ op: "push", text: "One.", sentence: 0 }],
      [{ op: "push", text: " Two.", sentence: 1 }],
    ]);
    remote.dispose();
  });

  it("sends the push before the replay the ready brings", () => {
    const { bridge, remote, ready } = setup();
    remote.setName("Yui");
    remote.setBusy(true);
    vi.mocked(bridge.emitSurface).mockClear();

    remote.pushSpeech("a");
    ready();

    expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([
      [{ op: "push", text: "a" }],
      [{ op: "name", name: "Yui" }],
      [{ op: "busy", busy: true }],
    ]);
    remote.dispose();
  });
});

describe("composing control", () => {
  function setup() {
    let control!: (op: MessageControlOp) => void;
    const bridge = {
      emitSurface: vi.fn(),
      onControl: (cb: (op: MessageControlOp) => void) => {
        control = cb;
        return () => {};
      },
    } as unknown as MessageBridge;
    const remote = createRemoteSurfaces(bridge);
    return { remote, control: (op: MessageControlOp) => control(op) };
  }

  it("forwards a boolean composing op exactly and drops a non-boolean one", () => {
    const { remote, control } = setup();
    const seen: boolean[] = [];
    expect(typeof remote.onComposingChange).toBe("function");
    remote.onComposingChange((on) => seen.push(on));
    control({ op: "composing", composing: true });
    control({ op: "composing", composing: false });
    control({ op: "composing", composing: "yes" } as never);
    control({ op: "composing" } as never);
    expect(seen).toEqual([true, false]);
    remote.dispose();
  });
});

it("forwards a Things to do pick from the message window to its listener", () => {
  let control!: (op: MessageControlOp) => void;
  const bridge = {
    emitSurface: vi.fn(),
    onControl: (cb: (op: MessageControlOp) => void) => {
      control = cb;
      return () => {};
    },
  } as unknown as MessageBridge;
  const remote = createRemoteSurfaces(bridge);
  const picks: ThingsPick[] = [];
  remote.onThingsPick((pick) => picks.push(pick));

  control({ op: "things", pick: { kind: "focus", choice: "focus_25", goal: "Review notes" } });

  expect(picks).toEqual([{ kind: "focus", choice: "focus_25", goal: "Review notes" }]);
  remote.dispose();
});
