// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const { dispatcher, webSocketTurns, speechPlayback, turnsState, turnLog } = vi.hoisted(() => {
  const opened = new Map<string, string>();
  let current: { id: number; trigger: { event_name: string } } | null = null;
  return {
    dispatcher: {
      cancel: vi.fn(),
      start: vi.fn(),
      getPosture: () => ({ state: "standing" as const }),
      onPosture: () => () => {},
    },
    webSocketTurns: {
      cut: vi.fn(() => ["t1"]),
      isOpened: (turnId: string) => opened.has(turnId),
      identity: (turnId: string) => ({
        turn_id: turnId,
        event_name: opened.get(turnId) ?? "backend",
      }),
    },
    speechPlayback: { interrupt: vi.fn() },
    turnLog: { current: () => current },
    turnsState: {
      open: (turnId: string, eventName: string) => {
        opened.set(turnId, eventName);
      },
      setCurrent: (turn: { id: number; trigger: { event_name: string } } | null) => {
        current = turn;
      },
      reset: () => {
        opened.clear();
        current = null;
      },
    },
  };
});

const { createSttEngine, voiceDeps } = vi.hoisted(() => ({
  createSttEngine: vi.fn(async () => ({})),
  voiceDeps: [] as Array<Parameters<typeof import("./voice/wire-voice").wireTurnVoice>[0]>,
}));

let toolPanelsActive = false;

import type { AttachedThread } from "../../contract";
import type { BusEnvelope } from "../../dispatcher/core/event-bus";
import { createUserInputSource } from "../../dispatcher/sources/user-input-source";
import type { ThreadsAttachRequest, UserTurnRouted } from "../../io/bridge/settings-bridge";
import { presetIdForWindow } from "../../settings/preset/active-preset";
import { type TurnCoreCollaborators, type TurnCorePhase1, wireTurnCore } from "./turn-core";

type WireTurnVoice = typeof import("./voice/wire-voice").wireTurnVoice;

const motionCatalog = {
  agentMotionIds: () => [],
  subscribe: () => () => {},
  setSpeaking: () => {},
};

const collaborators: TurnCoreCollaborators = {
  wireVoice: ((deps: Parameters<WireTurnVoice>[0]) => {
    voiceDeps.push(deps);
    return {
      voice: {
        speechPlayback,
        turnOutput: {},
        speakFailure: () => {},
        resumeThinking: () => {},
        filler: { pause: () => {}, resume: () => {} },
        onSynthFailure: () => () => {},
        onTtsReach: () => () => {},
        reconnectTts: async () => true,
        voiceAvailable: () => true,
        createSttEngine,
        dispose: () => {},
        onUtteranceStart: () => () => {},
        onUtteranceEnd: () => () => {},
      },
      voiceInput: { setStt: () => {} },
      voiceErrorDwell: { show: () => {} },
      turnLog,
      previousTurn: {},
      quotedTurn: {},
      webSocketTurns,
      setProactiveSource: () => {},
      setStrolling: () => {},
      bindDozing: () => {},
    };
  }) as unknown as WireTurnVoice,
  wireVocabulary: (() => ({
    vocabulary: () => ({}),
    onConfigChange: () => {},
    subscribe: () => () => {},
    dispose: () => {},
  })) as unknown as TurnCoreCollaborators["wireVocabulary"],
  wireDispatcher: (() => ({
    dispatcher,
    toolPanels: { speechOwed() {}, isActive: () => toolPanelsActive },
    setPeek: () => {},
    onTurnAdmitted: () => () => {},
  })) as unknown as TurnCoreCollaborators["wireDispatcher"],
  applyAvatarConfig: () => {},
  wirePlayback: () => () => {},
  wireWebSocketTransport: () => () => {},
};

beforeEach(() => {
  turnsState.reset();
  toolPanelsActive = false;
});

function wire(over: Partial<TurnCorePhase1> = {}) {
  let onStop: () => void = () => {};
  let onStopTurns: () => void = () => {};
  const teardowns: Array<() => void> = [];
  const phase1 = {
    config: { get: () => ({}) },
    renderer: { canResolveEmotion: () => true },
    surfaces: {
      onStop: (cb: () => void) => (onStop = cb),
      onSubmit: () => {},
      onComposingChange: () => {},
      setCommands: () => {},
      onCommand: () => {},
      showCommandReply: () => {},
      onCommandReplyClose: () => {},
      setAsks: vi.fn(),
    },
    onStopTurns: (cb: () => void) => {
      onStopTurns = cb;
      return () => {};
    },
    settings: {},
    conversation: {},
    vrm: {
      vrmSelection: { getActive: () => ({ url: "/a.vrm" }) },
      loadVrmSerialized: async () => {},
      onVrmLoaded: () => () => {},
    },
    speaker: {
      migrateVoiceIds: async () => {},
      refreshVoiceList: () => {},
      checkTtsServer: async () => null,
    },
    ...over,
  } as unknown as TurnCorePhase1;
  const core = wireTurnCore({} as never, phase1, {
    contextProviders: {
      reader: { core: () => ({}) as never, read: async () => ({}) as never },
    },
    screenCapturer: {} as never,
    openSettings: () => {},
    turnNotice: { show: () => {}, clear: () => {} },
    asks: { put: () => {}, remove: () => {} },
    hold: { held: () => false, suspended: () => false, subscribe: () => () => {} },
    readSkill: async () => "",
    collaborators,
    register: (teardown) => teardowns.push(teardown),
    ensureActive: () => {},
  });
  return { core, teardowns, stop: () => onStop(), stopFromUnified: () => onStopTurns() };
}

describe("wireTurnCore", () => {
  it("names a request-transport turn from the current turn log and calls no turn unsolicited", async () => {
    turnsState.setCurrent({ id: 42, trigger: { event_name: "focus.ended" } });
    const core = await wire({
      getEndpoints: () => ({ chat_api: "chat_completions" }) as never,
    }).core;

    expect({
      requestTurn: core.turns.identity("42"),
      requestUnsolicited: core.turns.isUnsolicited("42"),
      otherUnsolicited: core.turns.isUnsolicited("43"),
    }).toEqual({
      requestTurn: { turn_id: "42", event_name: "focus.ended" },
      requestUnsolicited: false,
      otherUnsolicited: false,
    });
  });

  it("names a WebSocket turn by its opened event, a backend turn as backend, and refuses only the backend one", async () => {
    turnsState.open("43", "focus.ended");
    turnsState.setCurrent({ id: 42, trigger: { event_name: "focus.ended" } });
    const core = await wire({
      getEndpoints: () => ({ chat_api: "websocket" }) as never,
    }).core;

    expect({
      wsTurn: core.turns.identity("43"),
      backendTurn: core.turns.identity("44"),
      wsUnsolicited: core.turns.isUnsolicited("43"),
      backendUnsolicited: core.turns.isUnsolicited("44"),
    }).toEqual({
      wsTurn: { turn_id: "43", event_name: "focus.ended" },
      backendTurn: { turn_id: "44", event_name: "backend" },
      wsUnsolicited: false,
      backendUnsolicited: true,
    });
  });

  it("stops the turn from the stop button: cancels, cuts the WebSocket turns and interrupts the speech", async () => {
    const h = wire();
    const core = await h.core;
    const onStop = h.stop;

    const { stopTurn } = await core.connect({ onSubmit: () => {}, motionCatalog });
    onStop();

    expect(dispatcher.cancel).toHaveBeenCalledOnce();
    expect(speechPlayback.interrupt).toHaveBeenCalledOnce();
    expect(stopTurn()).toEqual(["t1"]);
  });

  it("stops the turn the same way when the unified window asks every window to stop", async () => {
    const h = wire();
    const core = await h.core;
    await core.connect({ onSubmit: () => {}, motionCatalog });
    dispatcher.cancel.mockClear();
    speechPlayback.interrupt.mockClear();

    h.stopFromUnified();

    expect(dispatcher.cancel).toHaveBeenCalledOnce();
    expect(speechPlayback.interrupt).toHaveBeenCalledOnce();
  });

  it("sends speech to the unified window while it shows, and a speech onset only tells that window, without stopping here", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const emitVoiceSegment = vi.fn();
    const emitSpeechOnset = vi.fn();
    const h = wire({
      unifiedShown: { get: () => true },
      emitVoiceSegment,
      emitSpeechOnset,
      userInput: { submitVoice: () => {} } as never,
      settings: { vadSettings: { get: () => ({ bargeIn: true }) } } as never,
    });
    const core = await h.core;
    await core.connect({ onSubmit: () => {}, motionCatalog });
    const voice = voiceDeps.at(-1)!;

    voice.submitVoice("hi");
    voice.onVoiceTurnStart?.();

    expect(emitVoiceSegment).toHaveBeenCalledExactlyOnceWith({ text: "hi" });
    expect(emitSpeechOnset).toHaveBeenCalledOnce();
    expect(dispatcher.cancel).not.toHaveBeenCalled();
    expect(webSocketTurns.cut).not.toHaveBeenCalled();
    expect(speechPlayback.interrupt).not.toHaveBeenCalled();
  });

  it("sends the backend no stop when the unified window's stop reaches a window with nothing running", async () => {
    webSocketTurns.cut.mockReturnValueOnce([]);
    const sendStop = vi.fn(() => true);
    const off = () => () => {};
    const h = wire({
      webSocketClient: {
        sendStop,
        sendVocabulary: () => {},
        getCommands: () => [],
        onCommands: off,
        onCommandReply: off,
        sendCommand: () => true,
        onAsk: off,
        onAskEnd: off,
        onState: off,
      } as never,
    });
    const core = await h.core;
    await core.connect({ onSubmit: () => {}, motionCatalog });

    h.stopFromUnified();

    expect(sendStop).not.toHaveBeenCalled();
  });

  it("does not create an STT engine in a bound pet", async () => {
    await wire({ bound: true }).core;
    expect(createSttEngine).not.toHaveBeenCalled();
  });

  it("reports whether the tool panels are active", async () => {
    const core = await wire().core;
    const before = core.isToolsActive();
    toolPanelsActive = true;

    expect([before, core.isToolsActive()]).toEqual([false, true]);
  });

  describe("main's attached Threads", () => {
    const A = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
    const B = { id: "slack:C07:1732", source: "slack", title: "0.9 cut" };
    const C = { id: "codex:7", source: "codex", title: "Fix the flaky test" };
    const D = { id: "codex:8", source: "codex", title: "Bump the lockfile" };

    async function main() {
      let request: (r: ThreadsAttachRequest) => void = () => {};
      let ready: () => void = () => {};
      let routedTurn: (e: UserTurnRouted) => void = () => {};
      type Submit = (text: string, images: string[], threads: AttachedThread[]) => void;
      const submits: Submit[] = [];
      let open = false;
      const pushed: BusEnvelope[] = [];
      const emitThreadsAttached = vi.fn();
      const setThreads = vi.fn();
      const summonInput = vi.fn(() => {
        open = true;
      });
      const h = wire({
        unifiedShown: { get: () => false },
        threadsAttach: {
          onThreadsAttachRequest: (cb) => {
            request = cb;
            return () => {};
          },
          onThreadsReady: (cb) => {
            ready = cb;
            return () => {};
          },
          onUserTurnRouted: (cb) => {
            routedTurn = cb;
            return () => {};
          },
          emitThreadsAttached,
        },
        userInput: createUserInputSource({
          push: (e) => pushed.push(e) > 0,
          pop: () => null,
          snapshot: () => [],
        }),
        surfaces: {
          onStop: () => {},
          onSubmit: (cb: Submit) => submits.push(cb),
          onComposingChange: () => {},
          setCommands: () => {},
          onCommand: () => {},
          showCommandReply: () => {},
          onCommandReplyClose: () => {},
          setAsks: vi.fn(),
          setThreads,
          onThreadRemove: () => {},
          summonInput,
          isInputOpen: () => open,
        } as never,
      });
      await (await h.core).connect({ onSubmit: () => {}, motionCatalog });
      return {
        toggle: (thread: AttachedThread) => request({ op: "toggle", thread }),
        remove: (thread: AttachedThread) => request({ op: "remove", thread }),
        ready: () => ready(),
        routedTurn: (e: UserTurnRouted) => routedTurn(e),
        submit: (text: string, threads: AttachedThread[]) => {
          for (const cb of submits) cb(text, [], threads);
        },
        restore: (threads: AttachedThread[]) => voiceDeps.at(-1)!.restoreThreads?.(threads),
        speak: (text: string) => voiceDeps.at(-1)!.submitVoice(text),
        shown: () => setThreads.mock.lastCall?.[0],
        sent: () => emitThreadsAttached.mock.lastCall?.[0],
        payloads: () => pushed.map((e) => e.payload),
        summonInput,
      };
    }

    it("attaches each Thread once, opens a closed input on the first, and tells the Threads window on every change and on its ready", async () => {
      const m = await main();

      m.toggle(A);
      m.toggle(B);
      m.toggle(A);
      m.toggle(C);
      m.remove(B);
      m.toggle(A);

      expect(m.shown()).toEqual([C, A]);
      expect(m.sent()).toEqual({ threads: [C, A] });
      expect(m.summonInput).toHaveBeenCalledOnce();

      m.ready();
      expect(m.sent()).toEqual({ threads: [C, A] });
    });

    it("sends the Threads a submit showed, keeps one attached after the click, and puts a failed send's back once", async () => {
      const m = await main();
      m.toggle(A);
      m.toggle(B);
      m.toggle(C);

      m.toggle(D);
      m.submit("handle these", [A, B, C]);

      expect(m.payloads()).toEqual([{ text: "handle these", threads_attached: [A, B, C] }]);
      expect(m.shown()).toEqual([D]);

      m.remove(D);
      m.submit("thanks", []);
      expect(m.payloads().at(-1)).toEqual({ text: "thanks" });

      m.restore([A, B, C]);
      m.restore([A]);
      expect(m.shown()).toEqual([A, B, C]);

      m.routedTurn({ sendId: "s1", to: presetIdForWindow(), text: "", threads: [A, C] });
      expect(m.shown()).toEqual([B]);
    });

    it("sends the shown Threads with a spoken message and drops them", async () => {
      const m = await main();
      m.toggle(A);
      m.toggle(B);

      m.speak("handle these");

      expect(m.payloads()).toEqual([{ text: "handle these", threads_attached: [A, B] }]);
      expect(m.shown()).toEqual([]);
    });
  });
});
