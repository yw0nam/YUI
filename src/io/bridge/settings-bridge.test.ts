// @vitest-environment jsdom
/**
 * settings-bridge.test.ts — cross-window settings bridge.
 *
 * Pins the contract for src/io/bridge/settings-bridge.ts:
 *   createSettingsBridge(transport, { windowKind }) builds a typed bus over an injectable transport.
 *   Two bridge instances sharing one fake transport simulate two Tauri windows —
 *   an emit on A delivers to the matching on* callback on B.
 *   Disposers (per-listener and dispose()) stop delivery.
 *
 * The default transport selection (Tauri dynamic import / BroadcastChannel / no-op)
 * is integration and intentionally not unit-tested here.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeTransport } from "./core/bridge-core";
import type { MessageSurfaceOp } from "./message/surface-ops";
import { type channels, createSettingsBridge, type SettingsBridge } from "./settings-bridge";

// In-memory pub/sub transport shared by two bridges (= two windows).
function createFakeTransport(): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  return {
    emit(name, payload) {
      const set = listeners.get(name);
      if (!set) return;
      for (const cb of [...set]) cb(payload);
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

interface Row {
  name: string;
  args: unknown[];
  /** The payload the envelope carries. */
  wire: unknown;
  /** The arguments the receiving callback gets. */
  delivered: unknown[];
  scope: "shared" | "preset";
  settled?: true;
}

const none = { args: [], wire: undefined, delivered: [] };
const THREAD = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
const MENU_STATE = {
  talk: false,
  things: "ready",
  rest: null,
  clickThrough: false,
  listen: false,
  unified: false,
  bodies: [{ id: "yui", label: "Yui" }],
  body: "yui",
  voices: [{ id: "", label: "" }],
  voice: "",
  pace: "normal",
  waiting: 2,
  lettersUnread: 0,
  attitude: "warm",
};
const MENU_OPEN = {
  type: "open",
  id: "main#1",
  kind: "main",
  name: "Yui",
  state: MENU_STATE,
  frame: { x: 300, y: 517, width: 400, height: 600 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 },
  head: 150,
  nameTop: 90,
  chest: { x: 200, y: 260 },
  hitTest: {
    hysteresis_margin_px: 12,
    poll_interval_ms: 50,
    debounce_samples: 2,
    alpha_threshold: 0.1,
  },
};
const same = (value: unknown) => ({ args: [value], wire: value, delivered: [value] });

const rows: Record<keyof typeof channels, Row> = {
  SpeechStream: {
    name: "yui://speech-stream",
    scope: "shared",
    ...same({ preset: "a", op: { op: "push", text: "hi" } }),
  },
  SpeechStreamAsk: { name: "yui://speech-stream-ask", scope: "shared", ...none },
  StopTurns: { name: "yui://stop-turns", scope: "shared", ...none },
  SpeechOnset: { name: "yui://speech-onset", scope: "shared", ...none },
  SpeechStreamControl: {
    name: "yui://speech-stream-control",
    scope: "shared",
    ...same({ preset: "a", op: { op: "input-error-action" } }),
  },
  SettingsPage: {
    name: "yui://settings-page",
    scope: "shared",
    ...same({ preset: "a", page: "connection" }),
  },
  SettingsStage: {
    name: "yui://settings-stage",
    scope: "shared",
    ...same({ preset: null, spot: { x: 100, y: 80, width: 400, height: 600, scale: 2 } }),
  },
  SettingsStageAsk: { name: "yui://settings-stage-ask", scope: "shared", ...none },
  OpenDevtools: { name: "yui://open-devtools", scope: "shared", ...none },
  ThreadsOpen: { name: "yui://threads-open", scope: "shared", ...same({ tab: "terminal" }) },
  ThreadsReady: { name: "yui://threads-ready", scope: "shared", ...none },
  ThreadsClosed: { name: "yui://threads-closed", scope: "shared", ...none },
  ThreadsPresented: {
    name: "yui://threads-presented",
    scope: "shared",
    ...same({ present: "p1" }),
  },
  ThreadsAttachRequest: {
    name: "yui://threads-attach-request",
    scope: "shared",
    ...same({ op: "toggle", thread: THREAD }),
  },
  ThreadsAttached: {
    name: "yui://threads-attached",
    scope: "shared",
    ...same({ threads: [THREAD] }),
  },
  ThreadsOpenRequest: {
    name: "yui://threads-open-request",
    scope: "shared",
    args: ["terminal"],
    wire: { tab: "terminal" },
    delivered: ["terminal"],
  },
  SettingsChanged: {
    name: "yui://settings-changed",
    scope: "shared",
    ...none,
    delivered: ["pet"],
  },
  MouthPreview: { name: "yui://mouth-preview", scope: "preset", ...same(0.3) },
  MotionPreview: {
    name: "yui://motion-preview",
    scope: "preset",
    ...same({ id: "happy", clip: "/motions/happy.vrma" }),
  },
  FillerPreview: {
    name: "yui://filler-preview",
    scope: "preset",
    ...same({ id: "p1", text: "One moment.", emotion: "happy", voiceOn: true, reconnect: true }),
  },
  FillerPreviewStop: {
    name: "yui://filler-preview-stop",
    scope: "preset",
    ...same({ id: "p1" }),
  },
  FillerPreviewEnded: {
    name: "yui://filler-preview-ended",
    scope: "preset",
    ...same({ id: "p1", result: "spoken", noVoiceDirection: true }),
  },
  FillerPreviewReceived: {
    name: "yui://filler-preview-received",
    scope: "preset",
    ...same({ id: "p1" }),
  },
  RelationPreview: {
    name: "yui://relation-preview",
    scope: "preset",
    ...same({ from: "neutral", to: "warm" }),
  },
  VoiceSet: { name: "yui://voice-set", scope: "shared", ...same(true) },
  VoiceState: { name: "yui://voice-state", scope: "shared", ...same({ state: "listening" }) },
  WebSocketState: {
    name: "yui://websocket-state",
    scope: "preset",
    ...same({ kind: "disconnected" }),
  },
  WebSocketStateAsk: { name: "yui://websocket-state-ask", scope: "preset", ...none },
  WebSocketReset: { name: "yui://websocket-reset", scope: "preset", ...none },
  SessionReset: { name: "yui://session-reset", scope: "preset", ...same("a") },
  FirstConversationConnected: {
    name: "yui://first-conversation-connected",
    scope: "preset",
    ...none,
  },
  FirstConversationReplay: { name: "yui://first-conversation-replay", scope: "preset", ...none },
  WebSocketReconnect: { name: "yui://websocket-reconnect", scope: "preset", ...none },
  Delegations: {
    name: "yui://delegations",
    scope: "preset",
    ...same([{ id: "d1", title: "build", started_at: 1, state: "running" }]),
  },
  DelegationsAsk: { name: "yui://delegations-ask", scope: "preset", ...none },
  Reasoning: { name: "yui://reasoning", scope: "preset", ...same({ text: "x", live: true }) },
  ReasoningAsk: { name: "yui://reasoning-ask", scope: "preset", ...none },
  PushToTalkRefused: {
    name: "yui://push-to-talk-refused",
    scope: "shared",
    ...same(null),
  },
  PushToTalkRefusedAsk: { name: "yui://push-to-talk-refused-ask", scope: "shared", ...none },
  HelpGuide: {
    name: "yui://help-guide",
    scope: "preset",
    ...same({ guide: "controls", text: "help" }),
  },
  PresetChanged: {
    name: "yui://preset-changed",
    scope: "shared",
    settled: true,
    ...same({ active: "b" }),
  },
  PetWindowsChanged: {
    name: "yui://pet-windows-changed",
    scope: "shared",
    settled: true,
    ...none,
  },
  CharacterAddressed: {
    name: "yui://character-addressed",
    scope: "shared",
    ...same({ from: "p1", name: "Perlica", to: "p2", text: "x", ts: 1 }),
  },
  UserTurnRouted: {
    name: "yui://user-turn-routed",
    scope: "shared",
    ...same({ sendId: "s1", to: "p2", text: "x" }),
  },
  VoiceSegment: { name: "yui://voice-segment", scope: "shared", ...same({ text: "hello" }) },
  UserTurnDone: {
    name: "yui://user-turn-done",
    scope: "shared",
    ...same({ sendId: "s1", preset: "p2" }),
  },
  CharacterMenu: { name: "yui://character-menu", scope: "shared", ...same(MENU_OPEN) },
};

type Method = (...args: unknown[]) => unknown;
const call = (bridge: SettingsBridge, method: string, ...args: unknown[]): unknown =>
  (bridge as unknown as Record<string, Method>)[method]!(...args);

describe("every channel", () => {
  afterEach(() => history.replaceState(null, "", "/"));

  function windows() {
    const t = createFakeTransport();
    const sent = vi.spyOn(t, "emit");
    const open = (windowKind: "pet" | "settings", preset: string) => {
      history.replaceState(null, "", `/?preset=${preset}`);
      return createSettingsBridge(t, { windowKind });
    };
    return {
      t,
      sent,
      sender: open("pet", "a"),
      samePreset: open("settings", "a"),
      otherPreset: open("settings", "b"),
    };
  }

  it.each(Object.entries(rows))("round-trips %s through two windows", async (key, row) => {
    const { t, sent, sender, samePreset, otherPreset } = windows();
    const [self, a, b] = [sender, samePreset, otherPreset].map((bridge) => {
      const cb = vi.fn();
      call(bridge, `on${key}`, cb);
      return cb;
    });

    const returned = call(sender, `emit${key}`, ...row.args);

    if (row.settled) await expect(returned).resolves.toBeUndefined();
    else expect(returned).toBeUndefined();
    expect(
      sent.mock.calls.map(([name, env]) => [name, (env as { payload: unknown }).payload]),
    ).toStrictEqual([[row.name, row.wire]]);
    expect(self).not.toHaveBeenCalled();
    expect(a!.mock.calls).toStrictEqual([row.delivered]);
    expect(b!.mock.calls).toStrictEqual(row.scope === "shared" ? [row.delivered] : []);

    // An envelope without a preset reaches only the shared channels.
    t.emit(row.name, { __src: "other", __kind: "pet", payload: row.wire });
    expect(a!.mock.calls).toStrictEqual(
      row.scope === "shared" ? [row.delivered, row.delivered] : [row.delivered],
    );
  });

  // A click handler passes its event (#2603); a channel that carries nothing must not send it.
  it.each(
    Object.entries(rows).filter(([, row]) => row.args.length === 0 && row.delivered.length === 0),
  )("sends no payload on %s when called with a click event", (key, row) => {
    const { sent, sender, samePreset } = windows();
    const cb = vi.fn();
    call(samePreset, `on${key}`, cb);
    const event: Record<string, unknown> = { type: "click" };
    event.self = event;

    call(sender, `emit${key}`, event);

    expect(
      sent.mock.calls.map(([name, env]) => [name, (env as { payload: unknown }).payload]),
    ).toStrictEqual([[row.name, undefined]]);
    expect(cb.mock.calls).toStrictEqual([[]]);
  });

  it.each([
    ["MouthPreview", undefined, [[null]]],
    [
      "MotionPreview",
      { id: "happy", clip: "/motions/happy.vrma" },
      [[{ id: "happy", clip: "/motions/happy.vrma" }]],
    ],
    ["MotionPreview", { id: "", clip: "/motions/happy.vrma" }, []],
    ["MotionPreview", { id: "happy", clip: "" }, []],
    ["MotionPreview", { id: "happy", clip: 7 }, []],
    ["MotionPreview", { id: "happy" }, []],
    ["MotionPreview", null, []],
    [
      "FillerPreview",
      { id: "p1", text: "One moment.", emotion: null, voiceOn: false },
      [[{ id: "p1", text: "One moment.", emotion: null, voiceOn: false }]],
    ],
    ["FillerPreview", { id: "p1", text: "One moment.", emotion: "loud", voiceOn: true }, []],
    ["FillerPreviewStop", { id: "" }, []],
    ["FillerPreviewEnded", { id: "p1", result: "lost" }, []],
    ["FillerPreviewReceived", { id: "" }, []],
    ["RelationPreview", { from: "none", to: "warm" }, [[{ from: "none", to: "warm" }]]],
    ["RelationPreview", { from: "warm", to: "none" }, [[{ from: "warm", to: "none" }]]],
    ["RelationPreview", "warm", []],
    ["RelationPreview", null, []],
    ["RelationPreview", { from: "loud", to: "warm" }, []],
    ["RelationPreview", { from: "warm", to: "loud" }, []],
    ["RelationPreview", { from: "warm" }, []],
    ["RelationPreview", 3, []],
    ["VoiceSet", undefined, [[false]]],
    ["Delegations", "garbage", [[[]]]],
    ["Reasoning", null, []],
    ["PushToTalkRefused", "Ctrl+Shift+K", [["Ctrl+Shift+K"]]],
    ["PushToTalkRefused", 42, []],
    [
      "ThreadsAttachRequest",
      { op: "remove", thread: { ...THREAD, extra: 1 } },
      [[{ op: "remove", thread: THREAD }]],
    ],
    ["ThreadsAttachRequest", { op: "pin", thread: THREAD }, []],
    ["ThreadsAttachRequest", { op: "toggle", thread: { ...THREAD, id: "" } }, []],
    ["ThreadsAttachRequest", { op: "toggle", thread: { id: "t1", source: "gmail" } }, []],
    ["ThreadsAttached", { threads: [] }, [[{ threads: [] }]]],
    ["ThreadsAttached", { threads: [THREAD, { ...THREAD, title: 7 }] }, []],
    ["ThreadsAttached", { threads: "gmail:18c2" }, []],
    [
      "UserTurnRouted",
      {
        sendId: "s1",
        to: "p2",
        text: "x",
        skill: { name: "herdr", pluginId: "herdr", args: "x", body: "Add." },
      },
      [
        [
          {
            sendId: "s1",
            to: "p2",
            text: "x",
            skill: { name: "herdr", pluginId: "herdr", args: "x" },
          },
        ],
      ],
    ],
    ["UserTurnRouted", { sendId: "s1", to: "p2", text: "x", skill: { name: "add-plugin" } }, []],
    [
      "UserTurnRouted",
      { sendId: "s1", to: "p2", text: "x", skill: { name: "herdr", pluginId: 7, args: "x" } },
      [],
    ],
  ] as const)("normalizes a raw %s payload %j", (key, payload, calls) => {
    const { t, samePreset } = windows();
    const cb = vi.fn();
    call(samePreset, `on${key}`, cb);

    t.emit(rows[key].name, { __src: "other", __kind: "pet", __preset: "a", payload });

    expect(cb.mock.calls).toStrictEqual(calls);
  });
});

describe("createSettingsBridge", () => {
  it("ignores a message that carries no envelope", () => {
    const t = createFakeTransport();
    const b = createSettingsBridge(t, { windowKind: "settings" });
    const changed = vi.fn();
    const mouth = vi.fn();
    b.onSettingsChanged(changed);
    b.onMouthPreview(mouth);

    t.emit("yui://settings-changed", undefined);
    t.emit("yui://mouth-preview", 0.25);

    expect(changed).not.toHaveBeenCalled();
    expect(mouth).not.toHaveBeenCalled();
  });

  it("per-listener disposer stops delivery", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "settings" });
    const cb = vi.fn();
    const off = b.onMouthPreview(cb);

    a.emitMouthPreview(0.5);
    expect(cb).toHaveBeenCalledTimes(1);

    off();
    a.emitMouthPreview(0.7);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("dispose() removes all listeners created via the bridge", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "settings" });
    const mouth = vi.fn();
    const voice = vi.fn();
    b.onMouthPreview(mouth);
    b.onVoiceSet(voice);

    b.dispose();

    a.emitMouthPreview(0.5);
    a.emitVoiceSet(true);
    expect(mouth).not.toHaveBeenCalled();
    expect(voice).not.toHaveBeenCalled();
  });

  it("does not throw when the transport.emit throws", () => {
    const throwing: BridgeTransport = {
      emit() {
        throw new Error("transport down");
      },
      listen() {
        return () => {};
      },
    };
    const bridge = createSettingsBridge(throwing, { windowKind: "pet" });
    expect(() => bridge.emitMouthPreview(0.1)).not.toThrow();
    expect(() => bridge.emitSettingsChanged()).not.toThrow();
  });

  it("ignores a reasoning payload whose text is not a string", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "message" });
    const cb = vi.fn();
    b.onReasoning(cb);

    a.emitReasoning({ text: 5, live: true } as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it("ignores a reasoning payload whose live is not a boolean", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "message" });
    const cb = vi.fn();
    b.onReasoning(cb);

    a.emitReasoning({ text: "x", live: "yes" } as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it("delivers a Threads open request with a chip rect, a tab, or both", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "threads" });
    const cb = vi.fn();
    b.onThreadsOpen(cb);
    const chip = { x: 10, y: 20, width: 100, height: 30 };

    a.emitThreadsOpen({ chip });
    a.emitThreadsOpen({ tab: "terminal" });
    a.emitThreadsOpen({ chip, tab: "threads" });

    expect(cb.mock.calls).toEqual([[{ chip }], [{ tab: "terminal" }], [{ chip, tab: "threads" }]]);
  });

  it("delivers a Threads open request with a positive-size pet anchor rect", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "threads" });
    const cb = vi.fn();
    b.onThreadsOpen(cb);
    const pet = { x: 100, y: 50, width: 300, height: 600 };

    a.emitThreadsOpen({ pet });

    expect(cb.mock.calls).toEqual([[{ pet }]]);
  });

  it("delivers a Threads open request that names a Thread, asks for no focus and carries a present id", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "threads" });
    const cb = vi.fn();
    b.onThreadsOpen(cb);

    a.emitThreadsOpen({ tab: "threads", thread: "t1", focus: false, present: "p1" });

    expect(cb.mock.calls).toEqual([
      [{ tab: "threads", thread: "t1", focus: false, present: "p1" }],
    ]);
  });

  it.each([
    [{ thread: "" }],
    [{ thread: 7 }],
    [{ focus: true }],
    [{ focus: "no" }],
    [{ present: "" }],
    [{ present: 3 }],
  ])("ignores a Threads open request %j with a Thread, focus or present id outside the contract", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "threads" });
    const cb = vi.fn();
    b.onThreadsOpen(cb);

    a.emitThreadsOpen(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it.each([
    [{}],
    [{ present: "" }],
    [{ present: 3 }],
    [null],
  ])("ignores a Threads presented report %j with no present id", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "threads" });
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onThreadsPresented(cb);

    a.emitThreadsPresented(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it.each([
    [{ chip: { x: Number.NaN, y: 0, width: 1, height: 1 } }],
    [{ chip: { x: 0, y: 0, width: "1", height: 1 } }],
    [{ chip: null, tab: "terminal" }],
    [{ tab: "shell" }],
    [{ pet: null }],
    [{ pet: { x: Number.NaN, y: 0, width: 10, height: 10 } }],
    [{ pet: { x: 0, y: 0, width: 0, height: 10 } }],
    [{ pet: { x: 0, y: 0, width: 10, height: -1 } }],
    [{ pet: { x: 0, y: 0, width: "10", height: 10 } }],
  ])("ignores a Threads open request %j with a field outside the contract", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "threads" });
    const cb = vi.fn();
    b.onThreadsOpen(cb);

    a.emitThreadsOpen(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it("delivers a bound pet window's request to open the Threads window on a tab, and ignores another tab", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onThreadsOpenRequest(cb);

    a.emitThreadsOpenRequest("terminal");
    a.emitThreadsOpenRequest("threads");
    a.emitThreadsOpenRequest("shell" as never);

    expect(cb.mock.calls).toEqual([["terminal"], ["threads"]]);
  });

  it.each([
    [null],
    [{}],
    [{ active: 7 }],
    [{ active: "" }],
  ])("ignores a preset-changed payload %j without an active id", (payload) => {
    const t = createFakeTransport();
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onPresetChanged(cb);

    t.emit("yui://preset-changed", { __src: "other", __kind: "settings", payload });

    expect(cb).not.toHaveBeenCalled();
  });

  it("stops reasoning delivery on the per-listener disposer and on dispose()", () => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "message" });
    const cb = vi.fn();
    const ask = vi.fn();
    const off = b.onReasoning(cb);
    b.onReasoningAsk(ask);

    off();
    a.emitReasoning({ text: "late", live: false });
    expect(cb).not.toHaveBeenCalled();

    b.dispose();
    b.emitReasoningAsk();
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, {}],
    ["  user\nmessage  ", { user_message: "  user\nmessage  " }],
    [42, {}],
  ])("delivers a character-addressed event with user_message=%j", (userMessage, extra) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onCharacterAddressed(cb);

    a.emitCharacterAddressed({
      from: "perlica",
      name: "Perlica",
      to: "natsume",
      text: "natsume, you took my chair",
      ts: 1_717_000_000_000,
      user_message: userMessage,
    } as never);

    expect(cb).toHaveBeenCalledWith({
      from: "perlica",
      name: "Perlica",
      to: "natsume",
      text: "natsume, you took my chair",
      ts: 1_717_000_000_000,
      ...extra,
    });
  });

  it.each([
    { from: "perlica", name: "Perlica", to: "natsume", ts: 1 },
    { from: "perlica", name: "Perlica", to: 7, text: "x", ts: 1 },
    "garbage",
  ])("ignores a malformed character-addressed payload %j", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onCharacterAddressed(cb);

    a.emitCharacterAddressed(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it("delivers a routed user turn from the unified window to a pet window", () => {
    const t = createFakeTransport();
    const unified = createSettingsBridge(t, { windowKind: "unified" });
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    pet.onUserTurnRouted(cb);

    unified.emitUserTurnRouted({
      sendId: "s1",
      to: "natsume",
      text: "@Natsume hi",
      mention: "character",
    });
    unified.emitUserTurnRouted({ sendId: "s2", to: "natsume", text: "hi" });
    unified.emitUserTurnRouted({ sendId: "s3", to: "natsume", text: "hey", via: "voice" });
    unified.emitUserTurnRouted({ sendId: "s4", to: "natsume", text: "", threads: [THREAD] });

    expect(cb.mock.calls).toEqual([
      [{ sendId: "s1", to: "natsume", text: "@Natsume hi", mention: "character" }],
      [{ sendId: "s2", to: "natsume", text: "hi" }],
      [{ sendId: "s3", to: "natsume", text: "hey", via: "voice" }],
      [{ sendId: "s4", to: "natsume", text: "", threads: [THREAD] }],
    ]);
  });

  it("delivers main's voice segment to the unified window and drops one with no text", () => {
    const t = createFakeTransport();
    const main = createSettingsBridge(t, { windowKind: "pet" });
    const unified = createSettingsBridge(t, { windowKind: "unified" });
    const cb = vi.fn();
    unified.onVoiceSegment(cb);

    main.emitVoiceSegment({ text: "hello there" });
    main.emitVoiceSegment({ text: "" });
    main.emitVoiceSegment({ text: 7 } as never);

    expect(cb.mock.calls).toEqual([[{ text: "hello there" }]]);
  });

  it.each([
    { sendId: "s1", to: "natsume" },
    { sendId: 7, to: "natsume", text: "x" },
    { sendId: "s1", to: "natsume", text: "x", mention: "all" },
    { sendId: "s1", to: "natsume", text: "x", via: "text" },
    { sendId: "s1", to: "natsume", text: "x", threads: [{ id: "t1" }] },
    "garbage",
  ])("ignores a malformed user-turn-routed payload %j", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "unified" });
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    b.onUserTurnRouted(cb);

    a.emitUserTurnRouted(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it("delivers a settings page request from a pet window to the settings window", () => {
    const t = createFakeTransport();
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const settings = createSettingsBridge(t, { windowKind: "settings" });
    const cb = vi.fn();
    settings.onSettingsPage(cb);

    pet.emitSettingsPage({ preset: "a", page: "general" });
    pet.emitSettingsPage({ preset: null });

    expect(cb.mock.calls).toEqual([[{ preset: "a", page: "general" }], [{ preset: null }]]);
  });

  it("carries the key field a settings page request asks to focus", () => {
    const t = createFakeTransport();
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const settings = createSettingsBridge(t, { windowKind: "settings" });
    const cb = vi.fn();
    settings.onSettingsPage(cb);

    pet.emitSettingsPage({ preset: "a", page: "connection", focus: "chat_key" });

    expect(cb).toHaveBeenCalledExactlyOnceWith({
      preset: "a",
      page: "connection",
      focus: "chat_key",
    });
  });

  it.each([
    [{ preset: 3, page: "connection" }],
    [{ preset: "a", page: "nope" }],
    [{ preset: "a", page: "conn" }],
    [{ preset: "a", page: "persona" }],
    [{ preset: "a", page: "connection", focus: "nope" }],
    [{ preset: "a", page: "connection", focus: "listening" }],
    [{ page: "connection" }],
    ["connection"],
  ])("ignores a malformed settings page request %j", (payload) => {
    const t = createFakeTransport();
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const settings = createSettingsBridge(t, { windowKind: "settings" });
    const cb = vi.fn();
    settings.onSettingsPage(cb);

    pet.emitSettingsPage(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });

  it.each([
    [{ preset: "a", spot: null }, [[{ preset: "a", spot: null }]]],
    [{ preset: null, spot: { x: 1, y: 2, width: 400, height: 600, scale: Number.NaN } }, []],
    [{ preset: null, spot: { x: "1", y: 2, width: 400, height: 600, scale: 1 } }, []],
    [{ preset: null, spot: { x: 1, y: 2, width: 400, height: 600 } }, []],
    [{ preset: null, spot: { x: 1, y: 2, width: 400, height: 600, scale: 0 } }, []],
    [{ preset: 3, spot: null }, []],
    [{ spot: null }, []],
  ])("delivers a settings stage %j only with a finite spot or null", (payload, calls) => {
    const t = createFakeTransport();
    const settings = createSettingsBridge(t, { windowKind: "settings" });
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    pet.onSettingsStage(cb);

    settings.emitSettingsStage(payload as never);

    expect(cb.mock.calls).toStrictEqual(calls);
  });

  it.each([
    { x: 1, y: 2, width: 99, height: 600, scale: 1 },
    { x: 1, y: 2, width: 400, height: 2001, scale: 1 },
  ])("drops a settings stage spot %j sized outside 100 to 2000 pt", (spot) => {
    const t = createFakeTransport();
    const settings = createSettingsBridge(t, { windowKind: "settings" });
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const cb = vi.fn();
    pet.onSettingsStage(cb);

    settings.emitSettingsStage({ preset: null, spot });

    expect(cb).not.toHaveBeenCalled();
  });

  it.each([
    { sendId: "s1" },
    { sendId: "s1", preset: 7 },
    "garbage",
  ])("ignores a malformed user-turn-done payload %j", (payload) => {
    const t = createFakeTransport();
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const b = createSettingsBridge(t, { windowKind: "unified" });
    const cb = vi.fn();
    b.onUserTurnDone(cb);

    a.emitUserTurnDone(payload as never);

    expect(cb).not.toHaveBeenCalled();
  });
});

describe("speech stream", () => {
  function pair() {
    const transport = createFakeTransport();
    const pet = createSettingsBridge(transport, { windowKind: "pet" });
    const unified = createSettingsBridge(transport, { windowKind: "unified" });
    const received = vi.fn();
    unified.onSpeechStream(received);
    return { pet, unified, received };
  }

  it.each<MessageSurfaceOp>([
    { op: "commands", commands: [{ name: "status", description: "Info", args: "" }] },
    { op: "command-reply", reply: { kind: "clear" } },
    { op: "command-reply", reply: { kind: "pending", name: "status" } },
    { op: "command-reply", reply: { kind: "settled", name: "status", text: "OK" } },
    { op: "begin" },
    { op: "push", text: "hi" },
    { op: "push", text: "hi", sentence: 2 },
    { op: "playback", event: { sentence: 2, type: "start", durationMs: 900 } },
    { op: "playback", event: { sentence: 2, type: "end" } },
    { op: "playback", event: { sentence: 2, type: "skip" } },
    { op: "end" },
    { op: "end", defer: true },
    { op: "finish" },
    { op: "hide" },
    { op: "quote", quote: { text: "hey", via: "voice", images: 1 } },
    { op: "quote", quote: { text: "hey", via: "text", images: 0, mention: "everyone" } },
    { op: "quote", quote: { text: "", via: "text", images: 0, threads: ["Quote reply"] } },
    { op: "threads", threads: [THREAD] },
    { op: "restore-input", text: "x", images: [] },
    { op: "quote-signals", lines: [{ delivery: "urgent", source: "ci", text: "Build failed" }] },
    { op: "settle-quote" },
    { op: "clear-quote" },
    { op: "busy", busy: true },
    { op: "name", name: "Yui" },
    { op: "summon-input" },
    { op: "input-error", message: "Could not reach the backend" },
  ])("carries %j with its preset", (op) => {
    const { pet, received } = pair();

    pet.emitSpeechStream({ preset: "yui", op });

    expect(received).toHaveBeenCalledExactlyOnceWith({ preset: "yui", op });
  });

  it.each([
    null,
    { preset: "", op: { op: "end" } },
    { preset: "yui", op: "end" },
    { preset: "yui", op: { op: "other" } },
    { preset: "yui", op: { op: "dismiss-input" } },
    { preset: "yui", op: { op: "restore-input", text: "x", images: [7] } },
    { preset: "yui", op: { op: "threads", threads: [{ ...THREAD, source: null }] } },
    {
      preset: "yui",
      op: { op: "quote", quote: { text: "x", via: "text", images: 0, threads: [7] } },
    },
    { preset: "yui", op: { op: "push", text: 7 } },
    { preset: "yui", op: { op: "push", text: "x", sentence: -1 } },
    { preset: "yui", op: { op: "push", text: "x", sentence: 1.5 } },
    { preset: "yui", op: { op: "playback", event: { sentence: "2", type: "end" } } },
    { preset: "yui", op: { op: "playback", event: { sentence: 2, type: "start" } } },
    {
      preset: "yui",
      op: { op: "playback", event: { sentence: 2, type: "start", durationMs: -1 } },
    },
    {
      preset: "yui",
      op: { op: "playback", event: { sentence: 2, type: "start", durationMs: Infinity } },
    },
    { preset: "yui", op: { op: "quote", quote: { text: "x", via: "fax", images: 0 } } },
    {
      preset: "yui",
      op: { op: "quote", quote: { text: "x", via: "text", images: 0, mention: "all" } },
    },
    {
      preset: "yui",
      op: { op: "quote-signals", lines: [{ delivery: "now", source: "ci", text: "x" }] },
    },
    { preset: "yui", op: { op: "busy", busy: 1 } },
    { preset: "yui", op: { op: "input-error" } },
    ...[
      { op: "commands", commands: [{ name: "status", description: 1, args: "" }] },
      { op: "commands", commands: null },
      { op: "command-reply", reply: { kind: "pending", name: 1 } },
      { op: "command-reply", reply: { kind: "settled", name: "status" } },
      { op: "command-reply", reply: { kind: "other" } },
    ].map((op) => ({ preset: "yui", op })),
  ])("drops the malformed event %j", (payload) => {
    const { pet, received } = pair();

    pet.emitSpeechStream(payload as never);

    expect(received).not.toHaveBeenCalled();
  });

  it("carries a trigger line and drops one whose text is not a string", () => {
    const { pet, received } = pair();

    pet.emitSpeechStream({ preset: "yui", op: { op: "quote-trigger", text: "09:00 Morning" } });
    pet.emitSpeechStream({
      preset: "yui",
      op: { op: "quote-trigger", text: 7 },
    } as never);

    expect(received.mock.calls).toEqual([
      [{ preset: "yui", op: { op: "quote-trigger", text: "09:00 Morning" } }],
    ]);
  });

  it("carries the unified window's click on an error's fix back, stamped with the preset", () => {
    const { pet, unified } = pair();
    const control = vi.fn();
    pet.onSpeechStreamControl(control);

    unified.emitSpeechStreamControl({ preset: "yui", op: { op: "input-error-action" } });
    for (const bad of [
      { preset: "", op: { op: "input-error-action" } },
      { preset: "yui", op: { op: "submit", text: "x", images: [] } },
      { preset: "yui" },
    ])
      unified.emitSpeechStreamControl(bad as never);

    expect(control.mock.calls).toEqual([[{ preset: "yui", op: { op: "input-error-action" } }]]);
  });
});

it("carries a unified composing control and rejects a malformed one", () => {
  const transport = createFakeTransport();
  const pet = createSettingsBridge(transport, { windowKind: "pet" });
  const unified = createSettingsBridge(transport, { windowKind: "unified" });
  const control = vi.fn();
  pet.onSpeechStreamControl(control);
  unified.emitSpeechStreamControl({ preset: "yui", op: { op: "composing", composing: true } });
  unified.emitSpeechStreamControl({ preset: "yui", op: { op: "composing", composing: false } });
  unified.emitSpeechStreamControl({
    preset: "yui",
    op: { op: "composing", composing: 1 },
  } as never);
  unified.emitSpeechStreamControl({ preset: "yui", op: { op: "composing" } } as never);
  expect(control.mock.calls).toEqual([
    [{ preset: "yui", op: { op: "composing", composing: true } }],
    [{ preset: "yui", op: { op: "composing", composing: false } }],
  ]);
  pet.dispose();
  unified.dispose();
});

it.each([
  { op: "command", name: "status", args: "" },
  { op: "command-reply-close" },
])("carries a unified command control %j and rejects malformed controls", (op) => {
  const transport = createFakeTransport();
  const pet = createSettingsBridge(transport, { windowKind: "pet" });
  const unified = createSettingsBridge(transport, { windowKind: "unified" });
  const control = vi.fn();
  pet.onSpeechStreamControl(control);
  unified.emitSpeechStreamControl({ preset: "yui", op } as never);
  unified.emitSpeechStreamControl({
    preset: "yui",
    op: { op: "command", name: "status", args: 1 },
  } as never);
  expect(control.mock.calls).toEqual([[{ preset: "yui", op }]]);
  pet.dispose();
  unified.dispose();
});

describe("Character menu channel", () => {
  function pair() {
    const t = createFakeTransport();
    const pet = createSettingsBridge(t, { windowKind: "pet" });
    const menu = createSettingsBridge(t, { windowKind: "character-menu" });
    const received = vi.fn();
    menu.onCharacterMenu(received);
    return { pet, received };
  }

  it.each([
    MENU_OPEN,
    { type: "state", id: "main#1", state: MENU_STATE },
    { type: "state", id: "main#1", state: { ...MENU_STATE, things: "busy" } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, things: null } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, lettersUnread: 2 } },
    { type: "close", id: "main#1" },
    { type: "shown", id: "main#1" },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        rest: { kind: "focus", choice: "focus_25", startedAt: 1, endsAt: 1_500_001 },
      },
    },
    { type: "state", id: "main#1", state: { ...MENU_STATE, rest: { kind: "quiet" } } },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        rest: { kind: "focus", choice: "focus_25", startedAt: 1, endsAt: 2 },
      },
    },
    { type: "state", id: "main#1", state: { ...MENU_STATE, focusBreak: { endsAt: 300_000 } } },
    { type: "action", id: "main#1", action: "rest", value: "morning" },
    { type: "action", id: "main#1", action: "rest", value: "end" },
    { type: "action", id: "main#1", action: "things" },
    { type: "action", id: "main#1", action: "stepAside" },
    { type: "action", id: "main#1", action: "clickThrough", value: true },
    { type: "action", id: "pet-mio#2", action: "body", value: "natsume" },
    { type: "action", id: "main#1", action: "pace", value: "high" },
    { type: "action", id: "main#1", action: "settings", value: "voice" },
    { type: "action", id: "main#1", action: "settings" },
    { type: "action", id: "main#1", action: "threads", value: "terminal" },
    { type: "action", id: "main#1", action: "letters" },
    { type: "action", id: "main#1", action: "turnOff" },
    { type: "action", id: "main#1", action: "take", value: "left" },
    { type: "action", id: "main#1", action: "take", value: "right" },
    { type: "action", id: "main#1", action: "putBack" },
    { type: "action", id: "main#1", action: "hover", value: "slot" },
    { type: "action", id: "main#1", action: "hover", value: "held" },
    { type: "action", id: "main#1", action: "hover", value: null },
    {
      type: "state",
      id: "main#1",
      state: { ...MENU_STATE, hold: { phase: "in_place" } },
    },
    { type: "state", id: "main#1", state: { ...MENU_STATE, hold: { phase: "reach" } } },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        hold: { phase: "carry", rect: { x: 10, y: 20, width: 30, height: 40 } },
      },
    },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        hold: { phase: "held", rect: { x: 10, y: 20, width: 30, height: 40 } },
      },
    },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        hold: { phase: "return", rect: { x: 10, y: 20, width: 30, height: 40 } },
      },
    },
    { type: "closed", id: "main#1", refocus: true },
  ])("delivers the message %j", (message) => {
    const { pet, received } = pair();

    pet.emitCharacterMenu(message as never);

    expect(received.mock.calls).toEqual([[message]]);
  });

  it("delivers Quit and a resisted report for every resistible action, dropping values and non-resistible actions", () => {
    const { pet, received } = pair();

    pet.emitCharacterMenu({ type: "action", id: "main#1", action: "quit" } as never);
    pet.emitCharacterMenu({
      type: "action",
      id: "main#1",
      action: "quit",
      value: true,
    } as never);
    for (const action of ["step_aside", "turn-off", "rest", "reset"]) {
      pet.emitCharacterMenu({ type: "resisted", id: "main#1", action } as never);
    }
    pet.emitCharacterMenu({
      type: "resisted",
      id: "main#1",
      action: "click_through",
    } as never);

    expect(received.mock.calls).toEqual([
      [{ type: "action", id: "main#1", action: "quit" }],
      ...["step_aside", "turn-off", "rest", "reset"].map((action) => [
        { type: "resisted", id: "main#1", action },
      ]),
    ]);
  });

  it("drops take, putBack and hover actions with a value outside the contract", () => {
    const { pet, received } = pair();

    pet.emitCharacterMenu({ type: "action", id: "main#1", action: "take", value: "up" } as never);
    pet.emitCharacterMenu({ type: "action", id: "main#1", action: "take" } as never);
    pet.emitCharacterMenu({
      type: "action",
      id: "main#1",
      action: "putBack",
      value: true,
    } as never);
    pet.emitCharacterMenu({
      type: "action",
      id: "main#1",
      action: "hover",
      value: "other",
    } as never);
    pet.emitCharacterMenu({ type: "action", id: "main#1", action: "hover" } as never);

    expect(received).not.toHaveBeenCalled();
  });

  it("carries resistibleActions in the menu state and drops one with an action outside the contract", () => {
    const { pet, received } = pair();
    const state = { ...MENU_STATE, resistibleActions: ["rest", "reset"] };

    pet.emitCharacterMenu({ type: "state", id: "main#1", state } as never);
    pet.emitCharacterMenu({
      type: "state",
      id: "main#1",
      state: { ...MENU_STATE, resistibleActions: ["rest", "nope"] },
    } as never);
    pet.emitCharacterMenu({
      type: "state",
      id: "main#1",
      state: { ...MENU_STATE, resistibleActions: "quit" },
    } as never);

    expect(received.mock.calls).toEqual([[{ type: "state", id: "main#1", state }]]);
  });

  const ROWS = {
    label: "Remembering menu",
    status: "Paused",
    rows: [
      { id: "fix", icon: "note-fail", label: "Refused", value: "Change key", tone: "trouble" },
      {
        id: "forget",
        icon: "bin",
        label: "Delete memories",
        choices: [
          {
            id: "hour",
            label: "Last hour",
            question: "Delete it?",
            note: "Gone.",
            confirm: "Delete",
          },
        ],
      },
      { id: "settings", icon: "gear", label: "Settings", closes: true },
    ],
    announcement: "",
  };

  it("carries a menu of rows in an open and a state, and a row's pick", () => {
    const { pet, received } = pair();
    const messages = [
      { ...MENU_OPEN, state: ROWS },
      { type: "state", id: "main#1", state: ROWS },
      { type: "action", id: "main#1", action: "row", value: "settings" },
    ];

    for (const message of messages) pet.emitCharacterMenu(message as never);

    expect(received.mock.calls).toEqual(messages.map((message) => [message]));
  });

  it("delivers the good menu of rows alone when others hold a row outside the contract", () => {
    const { pet, received } = pair();
    const send = (state: unknown) =>
      pet.emitCharacterMenu({ type: "state", id: "main#1", state } as never);

    send({ ...ROWS, rows: [{ id: "", icon: "gear", label: "Settings" }] });
    send({ ...ROWS, rows: [{ id: "a", icon: "gear", label: "A", tone: "loud" }] });
    send({ ...ROWS, rows: [{ id: "a", icon: "gear", label: "A", choices: [{ id: "b" }] }] });
    send({ ...ROWS, announcement: 1 });
    pet.emitCharacterMenu({ type: "action", id: "main#1", action: "row" } as never);
    send(ROWS);

    expect(received.mock.calls).toEqual([[{ type: "state", id: "main#1", state: ROWS }]]);
  });

  it.each([
    ["none"],
    [null],
    ["close"],
  ] as const)("carries a menu state whose attitude is %j", (attitude) => {
    const { pet, received } = pair();
    const message = { type: "state", id: "main#1", state: { ...MENU_STATE, attitude } };

    pet.emitCharacterMenu(message as never);

    expect(received.mock.calls).toEqual([[message]]);
  });

  it("drops a menu state with an attitude outside the contract", () => {
    const { pet, received } = pair();

    pet.emitCharacterMenu({
      type: "state",
      id: "main#1",
      state: { ...MENU_STATE, attitude: "x" },
    } as never);

    expect(received).not.toHaveBeenCalled();
  });

  it.each([
    { ...MENU_OPEN, frame: { ...MENU_OPEN.frame, x: Number.NaN } },
    { ...MENU_OPEN, chest: { x: 200 } },
    { ...MENU_OPEN, state: { ...MENU_STATE, bodies: [{ id: 1, label: "Yui" }] } },
    { ...MENU_OPEN, state: { ...MENU_STATE, pace: "off" } },
    { ...MENU_OPEN, kind: "guest" },
    { type: "state", id: "main#1", state: { ...MENU_STATE, rest: "yes" } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, rest: true } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, clickThrough: "yes" } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, things: true } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, lettersUnread: -1 } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, hold: null } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, hold: { phase: "carry" } } },
    {
      type: "state",
      id: "main#1",
      state: { ...MENU_STATE, hold: { phase: "carry", rect: { x: 1, y: 2, width: 3 } } },
    },
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU_STATE,
        hold: { phase: "held", rect: { x: Number.NaN, y: 2, width: 3, height: 4 } },
      },
    },
    { type: "state", id: "main#1", state: { ...MENU_STATE, hold: { phase: "orbit" } } },
    { type: "state", id: "main#1", state: { ...MENU_STATE, resistibleActions: ["quit"] } },
    { type: "resisted", id: "main#1", action: "quit" },
    { type: "action", id: "main#1", action: "stepAside", value: true },
    { type: "action", id: "main#1", action: "clickThrough", value: "yes" },
    { type: "action", id: "main#1", action: "rest", value: true },
    { type: "action", id: "main#1", action: "pace", value: "turbo" },
    { type: "action", id: "main#1", action: "settings", value: "memory" },
    { type: "action", id: "main#1", action: "threads", value: "shell" },
    { type: "action", id: "main#1", action: "rest", value: "on" },
    { type: "action", id: "main#1", action: "dance" },
    { type: "closed", id: "main#1", refocus: "yes" },
    { type: "shown", id: "" },
    { type: "hello", id: "main#1" },
  ])("drops the malformed message %j", (message) => {
    const { pet, received } = pair();

    pet.emitCharacterMenu({ type: "shown", id: "main#1" });
    pet.emitCharacterMenu(message as never);

    expect(received.mock.calls).toEqual([[{ type: "shown", id: "main#1" }]]);
  });
});
