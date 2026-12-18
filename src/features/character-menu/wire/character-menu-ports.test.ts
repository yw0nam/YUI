import { beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "../../../ui/i18n";
import { createCharacterMenuPorts } from "./character-menu-ports";

beforeEach(() => setLocale("en"));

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
    stores: {
      restSettings: { end: vi.fn(), start: vi.fn() },
      basePaceSettings: { get: () => ({ pace: "normal" }), setPace: vi.fn() },
      unifiedChatSwitch: { get: () => ({ enabled: false }), setEnabled: vi.fn() },
      endpointsSettings: { get: () => ({ chat_api: "" }) },
    },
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

it("reads the hold while a take is running and leaves it out otherwise", () => {
  const hold = { phase: "held", rect: { x: 10, y: 20, width: 30, height: 40 } } as const;
  const quitTake = { request: vi.fn(), putBack: vi.fn(), hover: vi.fn(), hold: () => hold };
  const idle = { request: vi.fn(), putBack: vi.fn(), hover: vi.fn(), hold: () => undefined };
  const held = portsWith({ quitTake });
  const resting = portsWith({ quitTake: idle });

  expect([held.read("main#1").hold, "hold" in resting.read("main#1")]).toEqual([hold, false]);
});

it("forwards take, putBack and hover to the Quit take port and no-ops without it", () => {
  const quitTake = { request: vi.fn(), putBack: vi.fn(), hover: vi.fn(), hold: () => undefined };
  const ports = portsWith({ quitTake });

  expect([
    typeof ports.actions.take,
    typeof ports.actions.putBack,
    typeof ports.actions.hover,
  ]).toEqual(["function", "function", "function"]);
  ports.actions.take("left");
  ports.actions.putBack();
  ports.actions.hover("slot");

  expect([
    quitTake.request.mock.calls,
    quitTake.putBack.mock.calls,
    quitTake.hover.mock.calls,
  ]).toEqual([[["left"]], [[]], [["slot"]]]);

  const plain = portsWith();
  expect(() => {
    plain.actions.take("right");
    plain.actions.putBack();
    plain.actions.hover(null);
  }).not.toThrow();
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
