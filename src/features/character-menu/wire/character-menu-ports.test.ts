import { beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "../../../ui/i18n";
import { createCharacterMenuPorts } from "./character-menu-ports";

beforeEach(() => setLocale("en"));

const STORES = {
  restSettings: { end: () => {}, start: () => {}, focusBreak: () => null },
  basePaceSettings: { get: () => ({ pace: "normal" }), setPace: () => {} },
  unifiedChatSwitch: { get: () => ({ enabled: false }), setEnabled: () => {} },
  endpointsSettings: { get: () => ({ chat_api: "" }) },
};

function portsWith(over: Record<string, unknown> = {}) {
  return createCharacterMenuPorts({
    host: {
      boundId: "p1",
      name: () => "Yui",
      petWindows: { close: vi.fn() },
      threadsWindow: null,
      emitThreadsOpenRequest: vi.fn(),
      announceSessionReset: vi.fn(),
    },
    stores: STORES,
    rest: () => null,
    stepAside: vi.fn(),
    clickThrough: { get: () => ({ enabled: false }), setEnabled: vi.fn() },
    attitude: () => null,
    surfaces: { isInputOpen: () => false, summonInput: vi.fn(), dismissInput: vi.fn() },
    voiceInputStatus: { get: () => ({ state: "idle" }), set: vi.fn() },
    openSettings: vi.fn(),
    vrm: {
      vrmSelection: { list: () => [], getActiveId: () => "" },
      swapVrm: vi.fn(async () => {}),
    },
    speaker: {
      speakerSelection: { list: () => [], getActiveId: () => "" },
      swapSpeaker: vi.fn(async () => {}),
    },
    conversation: {
      sessionDiagnostics: { get: () => ({}) },
      chatHistoryStore: { current: () => [] },
    },
    getDefaultChatApi: () => undefined,
    threads: null,
    stopTurn: vi.fn(),
    ...over,
  } as never);
}

it("reads the menu state for a session with the actions the gate allows resisting", () => {
  const getResistibleActions = vi.fn(() => ["rest", "reset"] as const);
  const ports = portsWith({ getResistibleActions });

  const state = ports.read("main#1");

  expect(getResistibleActions).toHaveBeenCalledExactlyOnceWith("main#1");
  expect(state).toMatchObject({ resistibleActions: ["rest", "reset"] });
});

it("reads a running break and starts a Focus with its goal", () => {
  const start = vi.fn();
  const focusBreak = () => ({
    choice: "focus_25",
    goal: "Report",
    focusStartedAt: 1,
    endsAt: 2,
  });
  const ports = portsWith({
    stores: { ...STORES, restSettings: { ...STORES.restSettings, start, focusBreak } },
  });

  ports.actions.focus?.({ choice: "focus_50", goal: "Report" });

  expect(ports.read().focusBreak).toEqual({ endsAt: 2, goal: "Report" });
  expect(start.mock.calls).toEqual([["focus_50", { goal: "Report" }]]);
});

it("reads the hold while a take is running and leaves it out otherwise", () => {
  const hold = { phase: "held", rect: { x: 10, y: 20, width: 30, height: 40 } } as const;
  const quitTake = { request: vi.fn(), putBack: vi.fn(), hover: vi.fn(), hold: () => hold };
  const idle = { request: vi.fn(), putBack: vi.fn(), hover: vi.fn(), hold: () => undefined };
  const held = portsWith({ quitTake });
  const resting = portsWith({ quitTake: idle });

  expect([held.read("main#1").hold, "hold" in resting.read("main#1")]).toEqual([hold, false]);
});

it("forwards take, putBack and hover to the Quit take port", () => {
  const calls: unknown[] = [];
  const quitTake = {
    request: (side: string) => void calls.push(["request", side]),
    putBack: () => void calls.push(["putBack"]),
    hover: (over: string | null) => void calls.push(["hover", over]),
    hold: () => undefined,
  };
  const ports = portsWith({ quitTake });

  ports.actions.take("left");
  ports.actions.putBack();
  ports.actions.hover("held");

  expect(calls).toEqual([["request", "left"], ["putBack"], ["hover", "held"]]);
});

it("resolves the take action only after the request it returns settles", async () => {
  let release!: () => void;
  const taken = new Promise<void>((resolve) => {
    release = resolve;
  });
  const quitTake = {
    request: () => taken,
    putBack: () => {},
    hover: () => {},
    hold: () => undefined,
  };
  const ports = portsWith({ quitTake });

  let settled = false;
  const done = Promise.resolve(ports.actions.take("left")).then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(settled).toBe(false);
  release();
  await done;
  expect(settled).toBe(true);
});

it("leaves the state without a hold when the Quit take port is absent", () => {
  const ports = portsWith();

  ports.actions.take("right");
  ports.actions.putBack();
  ports.actions.hover(null);

  expect("hold" in ports.read("main#1")).toBe(false);
});

it("quits through the injected app command", async () => {
  const quitApp = vi.fn(async () => {});
  const ports = portsWith({ quitApp });

  expect(ports.actions.quit).toBeTypeOf("function");
  ports.actions.quit();
  await vi.waitFor(() => expect(quitApp).toHaveBeenCalledOnce());
});

it("shows a dismissible tray notice when the quit command rejects", async () => {
  const quitApp = vi.fn(async () => {
    throw new Error("ipc down");
  });
  const notice = { show: vi.fn(), clear: vi.fn() };
  const ports = portsWith({ quitApp, notice });

  expect(ports.actions.quit).toBeTypeOf("function");
  ports.actions.quit();
  await vi.waitFor(() =>
    expect(notice.show).toHaveBeenCalledExactlyOnceWith({
      message: "Could not quit YUI. Use Quit YUI in the system tray.",
      action: { label: "Dismiss", onClick: expect.any(Function) },
    }),
  );
  const shown = notice.show.mock.calls[0]![0] as { action: { onClick(): void } };
  shown.action.onClick();
  expect(notice.clear).toHaveBeenCalledOnce();
});
