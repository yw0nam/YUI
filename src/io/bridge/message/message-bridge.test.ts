// @vitest-environment jsdom
/**
 * message-bridge.test.ts — the pet ↔ message window bus.
 *
 * Two bridges over one fake transport stand in for the two Tauri windows:
 * surface ops travel pet → message, control ops travel message → pet, and
 * neither side hears its own emit.
 */

import { describe, expect, it, vi } from "vitest";
import type { BridgeTransport } from "../core/bridge-core";
import { createMessageBridge, type MessageControlOp } from "./message-bridge";
import { createRemoteSurfaces } from "./message-remote";
import type { MessageSurfaceOp } from "./surface-ops";
import type { ThingsPick } from "./things";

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

function pair() {
  const transport = createFakeTransport();
  return {
    pet: createMessageBridge(transport, { windowKind: "pet" }),
    message: createMessageBridge(transport, { windowKind: "message" }),
  };
}

const CONTROL_OPS: MessageControlOp[] = [
  { op: "command", name: "status", args: "" },
  { op: "submit", text: "hi", images: ["data:image/jpeg;base64,x"], threads: [] },
  { op: "stop" },
  { op: "input-open", open: true },
  { op: "input-draft", id: 3, draft: { text: "hi", images: ["data:image/jpeg;base64,x"] } },
  { op: "input-error-action" },
  { op: "speech-action", index: 1 },
  { op: "dock" },
  { op: "ready" },
];

describe("createMessageBridge", () => {
  it.each(CONTROL_OPS)("round-trips control op %j message → pet", (sent) => {
    const { pet, message } = pair();
    const cb = vi.fn();
    pet.onControl(cb);
    message.emitControl(sent);
    expect(cb).toHaveBeenCalledWith(sent);
  });

  it("drops a self-emitted surface op", () => {
    const { pet } = pair();
    const cb = vi.fn();
    pet.onSurface(cb);
    pet.emitSurface({ op: "begin" });
    expect(cb).not.toHaveBeenCalled();
  });

  it("drops a self-emitted control op", () => {
    const { message } = pair();
    const cb = vi.fn();
    message.onControl(cb);
    message.emitControl({ op: "dock" });
    expect(cb).not.toHaveBeenCalled();
  });

  it("keeps the two channels apart", () => {
    const { message } = pair();
    const surface = vi.fn();
    message.onSurface(surface);
    message.emitControl({ op: "dock" });
    expect(surface).not.toHaveBeenCalled();
  });

  it("dispose stops delivery", () => {
    const { pet, message } = pair();
    const cb = vi.fn();
    message.onSurface(cb);
    message.dispose();
    pet.emitSurface({ op: "begin" });
    expect(cb).not.toHaveBeenCalled();
  });

  it("delivers a trigger line whose text is a string and drops one that is not", () => {
    const { pet, message } = pair();
    const cb = vi.fn();
    message.onSurface(cb);

    pet.emitSurface({ op: "quote-trigger", text: "09:00 Morning greeting" });
    pet.emitSurface({ op: "quote-trigger", text: 7 } as unknown as MessageSurfaceOp);

    expect(cb).toHaveBeenCalledExactlyOnceWith({
      op: "quote-trigger",
      text: "09:00 Morning greeting",
    });
  });

  it.each(["control", "surface"] as const)("isolates message %s by preset", (channel) => {
    const t = createFakeTransport();
    history.replaceState(null, "", "/?preset=a");
    const a = createMessageBridge(t, { windowKind: "pet" });
    history.replaceState(null, "", "/?preset=b");
    const b = createMessageBridge(t, { windowKind: "pet" });
    const sender = createMessageBridge(t, { windowKind: "message" });
    const ca = vi.fn(),
      cb = vi.fn();
    if (channel === "control") {
      a.onControl(ca);
      b.onControl(cb);
      sender.emitControl({ op: "stop" });
    } else {
      a.onSurface(ca);
      b.onSurface(cb);
      sender.emitSurface({ op: "begin" });
    }
    expect(ca).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledTimes(1);
    a.dispose();
    b.dispose();
    sender.dispose();
    history.replaceState(null, "", "/");
  });
});

describe("createRemoteSurfaces — the pet-side adapter", () => {
  it("sends only the speech actions' labels and busy flags, routes a click back by index, and drops the callbacks on new speech and on hide", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const seen: MessageSurfaceOp[] = [];
    message.onSurface((op) => seen.push(op));
    const first = vi.fn();
    const second = vi.fn();

    remote.showSpeechActions([
      { label: "Hear the controls", onClick: first },
      { label: "Hear what she can do", busy: true, onClick: second },
    ]);
    expect(seen).toEqual([
      {
        op: "speech-actions",
        actions: [{ label: "Hear the controls" }, { label: "Hear what she can do", busy: true }],
      },
    ]);

    message.emitControl({ op: "speech-action", index: 1 });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();

    // New speech replaces the utterance carrying the actions — the routed click finds nothing.
    remote.beginSpeech();
    message.emitControl({ op: "speech-action", index: 1 });
    expect(second).toHaveBeenCalledTimes(1);

    // Hiding the speech drops them too.
    remote.showSpeechActions([{ label: "Hear the controls", onClick: first }]);
    remote.hideSpeech();
    message.emitControl({ op: "speech-action", index: 0 });
    expect(first).not.toHaveBeenCalled();
  });

  it("sends actions for one line only while that line is the one it sent, or the one an aside covers", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const sent: string[][] = [];
    message.onSurface((op) => {
      if (op.op === "speech-actions") sent.push(op.actions.map((action) => action.label));
    });
    const line = { turn_id: "t1", event_name: "backend.time_sensitive" };
    // A turn can carry a reminder and its own reply.
    const other = { turn_id: "t1", event_name: "user.text_submitted" };
    const gotIt = vi.fn();
    const show = (): void =>
      remote.showSpeechActions([{ label: "Got it", onClick: gotIt }], { for: line });

    remote.beginSpeech(line);
    show();
    remote.beginSpeech(undefined, { aside: true, parks: "new" });
    show();
    remote.restoreSpeech();
    show();
    // Another line's withdrawal leaves these buttons and their clicks alone.
    remote.showSpeechActions([], { for: other });
    message.emitControl({ op: "speech-action", index: 0 });
    remote.hideSpeech();
    show();
    remote.beginSpeech(other);
    show();
    remote.showSpeechActions([], { for: other });

    expect(sent).toEqual([["Got it"], ["Got it"], ["Got it"], []]);
    expect(gotIt).toHaveBeenCalledTimes(1);
  });

  it("sends an expiry with the actions it belongs to", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const seen: MessageSurfaceOp[] = [];
    message.onSurface((op) => seen.push(op));

    remote.showSpeechActions([{ label: "Reconnect", onClick: () => {} }], { expiresMs: 60_000 });

    expect(seen).toEqual([
      { op: "speech-actions", actions: [{ label: "Reconnect" }], expiresMs: 60_000 },
    ]);
  });

  it("mirrors the input-open state reported by the message window", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    expect(remote.isInputOpen()).toBe(false);

    message.emitControl({ op: "input-open", open: true });
    expect(remote.isInputOpen()).toBe(true);

    message.emitControl({ op: "input-open", open: false });
    expect(remote.isInputOpen()).toBe(false);
  });

  it("forwards submit and stop to the registered callbacks", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    remote.onSubmit(onSubmit);
    remote.onStop(onStop);

    message.emitControl({ op: "submit", text: "hi", images: ["data:x"], threads: [] });
    message.emitControl({ op: "stop" });

    expect(onSubmit).toHaveBeenCalledWith("hi", ["data:x"], []);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("forwards a Skill command's submit with its skill", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const onSubmit = vi.fn();
    remote.onSubmit(onSubmit);
    const thread = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
    const skill = { name: "herdr", pluginId: "herdr", args: "vault" };

    message.emitControl({ op: "submit", text: "vault", images: [], threads: [thread], skill });

    expect(onSubmit.mock.calls).toEqual([["vault", [], [thread], skill]]);
  });

  it("reports a dock request to the registered callback", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const onDock = vi.fn();
    remote.onDock(onDock);

    message.emitControl({ op: "dock" });
    expect(onDock).toHaveBeenCalledTimes(1);
  });

  it("reports a settings request to the registered callback", () => {
    const { pet, message } = pair();
    const remote = createRemoteSurfaces(pet);
    const onOpenSettings = vi.fn();
    remote.onOpenSettings(onOpenSettings);

    message.emitControl({ op: "open-settings" });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});

it.each([
  { kind: "request", text: "Set up a morning briefing for me." },
  { kind: "focus", choice: "focus_25" },
  { kind: "focus", choice: "focus_50", goal: "Review notes" },
  { kind: "connect" },
] as ThingsPick[])("round-trips a Things to do pick: %j", (pick) => {
  const { pet, message } = pair();
  const cb = vi.fn();
  pet.onControl(cb);

  message.emitControl({ op: "things", pick });

  expect(cb).toHaveBeenCalledExactlyOnceWith({ op: "things", pick });
});

it.each([
  { kind: "request" },
  { kind: "focus", choice: "hour" },
  { kind: "focus", choice: "focus_25", goal: 7 },
  { kind: "nope" },
  null,
  undefined,
])("drops a malformed Things to do pick: %j", (pick) => {
  const { pet, message } = pair();
  const cb = vi.fn();
  pet.onControl(cb);

  message.emitControl({ op: "things", pick } as never);

  expect(cb).not.toHaveBeenCalled();
});

it("delivers a composing control op with a boolean and drops one whose composing is not a boolean", () => {
  const { pet, message } = pair();
  const cb = vi.fn();
  pet.onControl(cb);
  message.emitControl({ op: "composing", composing: true });
  message.emitControl({ op: "composing", composing: false, text: "secret" } as never);
  message.emitControl({ op: "composing", composing: "yes" } as never);
  message.emitControl({ op: "composing" } as never);
  expect(cb.mock.calls).toEqual([
    [{ op: "composing", composing: true }],
    [{ op: "composing", composing: false }],
  ]);
});
