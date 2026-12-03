import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardrailsFixture } from "../../../config/load-test-helpers";
import type { MessageBridge, MessageControlOp } from "./message-bridge";
import { createRemoteSurfaces } from "./message-remote";

/** The caps configs/guardrails.json delivers through setAttachmentLimits. */
const LIMITS = guardrailsFixture().attachments;

it("replays only the waiting flag, commands, the command reply, the limits, the name and busy on ready, in that order", () => {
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
  vi.mocked(bridge.emitSurface).mockClear();
  control({ op: "ready" });

  expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([
    [{ op: "waiting", waiting: true }],
    [{ op: "commands", commands }],
    [{ op: "command-reply", reply }],
    [{ op: "attachment-limits", limits: LIMITS }],
    [{ op: "name", name: "Yui" }],
    [{ op: "busy", busy: true }],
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

describe("the streamed deltas", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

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

  it("sends the held delta on dispose and leaves no timer", () => {
    const { bridge, remote } = setup();
    remote.pushSpeech("a");
    expect(bridge.emitSurface).not.toHaveBeenCalled();

    remote.dispose();

    expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([[{ op: "push", delta: "a" }]]);
    vi.advanceTimersByTime(80);
    expect(bridge.emitSurface).toHaveBeenCalledTimes(1);
  });

  it("sends the held delta before the replay the ready brings", () => {
    const { bridge, remote, ready } = setup();
    remote.setName("Yui");
    remote.setBusy(true);
    vi.mocked(bridge.emitSurface).mockClear();

    remote.pushSpeech("a");
    ready();

    expect(vi.mocked(bridge.emitSurface).mock.calls).toEqual([
      [{ op: "push", delta: "a" }],
      [{ op: "name", name: "Yui" }],
      [{ op: "busy", busy: true }],
    ]);
    remote.dispose();
  });
});
