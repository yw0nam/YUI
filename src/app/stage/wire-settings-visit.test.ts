// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { avatarFixture } from "../../config/load-test-helpers";
import type { SettingsStage } from "../../io/bridge/settings-bridge";

const mocks = vi.hoisted(() => ({
  settingsVisit: {
    onStage: vi.fn<(spot: unknown) => Promise<void>>(),
    goHome: vi.fn<() => Promise<void>>(),
    place: vi.fn<() => Promise<void>>(),
    restoreSize: vi.fn<() => Promise<void>>(),
  },
  closed: new Map<string, () => void>(),
}));
vi.mock("../../features/settings-visit/ambient/settings-visit", () => ({
  createSettingsVisit: vi.fn<
    typeof import("../../features/settings-visit/ambient/settings-visit").createSettingsVisit
  >(() => mocks.settingsVisit),
}));
vi.mock("../../io/window/pet/window-dock", () => ({
  attachDock: vi.fn(),
  detachDock: vi.fn(),
  onSettingsStageEnded: vi.fn<
    typeof import("../../io/window/pet/window-dock").onSettingsStageEnded
  >(async (label, cb) => {
    mocks.closed.set(label, cb);
    return () => mocks.closed.delete(label);
  }),
}));

import { createSettingsVisit } from "../../features/settings-visit/ambient/settings-visit";
import { onSettingsStageEnded } from "../../io/window/pet/window-dock";
import { wireSettingsVisit } from "./wire-settings-visit";

const spot = { x: 100, y: 80, width: 400, height: 600, scale: 2 };
let onStage: (stage: SettingsStage) => void;
let takenOver: () => Promise<void>;
let released: () => void;
const emitSettingsStageAsk = vi.fn();
const teardowns: Array<() => void> = [];

beforeEach(() => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  onStage = undefined as never;
  released = () => {};
  takenOver = async () => {};
  mocks.settingsVisit.onStage.mockResolvedValue();
  mocks.settingsVisit.goHome.mockResolvedValue();
  mocks.settingsVisit.place.mockResolvedValue();
  mocks.settingsVisit.restoreSize.mockResolvedValue();
});
afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  mocks.closed.clear();
  vi.unstubAllGlobals();
});

async function wire(
  boundId: string | null,
  listening: Promise<void> = Promise.resolve(),
  isEntranceRunning: () => boolean = () => false,
) {
  wireSettingsVisit({
    boundId,
    onSettingsStage: (cb) => {
      onStage = cb;
      return () => {};
    },
    emitSettingsStageAsk,
    bridgeListening: () => listening,
    locomotion: {
      ready: Promise.resolve(),
      onMoverTakesOver: (cb: () => Promise<void>) => {
        takenOver = cb;
        return () => {};
      },
      onHoldReleased: (cb: () => void) => {
        released = cb;
        return () => {};
      },
    } as never,
    peek: { active: () => false, exit: async () => {} },
    availability: { canClaimBody: () => true },
    renderer: {} as never,
    hitTest: { setMoving: vi.fn() },
    getStageConfig: () => avatarFixture().stage,
    activeMood: { read: () => null },
    isEntranceRunning,
    register: (teardown) => teardowns.push(teardown),
  });
  await vi.waitFor(() => expect(onStage).toBeTypeOf("function"));
}

it.each([
  [null, null, 1],
  [null, "mio", 0],
  ["mio", "mio", 1],
  ["mio", null, 0],
])("a pet window bound to %j takes the stage spot sent for %j %d times", async (boundId, preset, times) => {
  await wire(boundId);

  onStage({ preset, spot });

  expect(mocks.settingsVisit.onStage).toHaveBeenCalledTimes(times);
});

it.each([
  [null, "settings"],
  ["mio", "settings-mio"],
])("a pet window bound to %j goes home when %s closes", async (boundId, label) => {
  await wire(boundId);

  mocks.closed.get(label)?.();

  expect(mocks.settingsVisit.goHome).toHaveBeenCalledOnce();
});

it("asks for the stage spot once its listener is in place", async () => {
  let listen!: () => void;
  await wire(
    null,
    new Promise((resolve) => {
      listen = resolve;
    }),
  );
  expect(emitSettingsStageAsk).not.toHaveBeenCalled();

  listen();

  await vi.waitFor(() => expect(emitSettingsStageAsk).toHaveBeenCalledOnce());
});

it("asks for the stage spot only once its close listener is in place too", async () => {
  let listen!: () => void;
  vi.mocked(onSettingsStageEnded).mockImplementationOnce(
    (_label, _cb) =>
      new Promise<() => void>((resolve) => {
        listen = () => resolve(() => {});
      }),
  );
  await wire(null);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(emitSettingsStageAsk).not.toHaveBeenCalled();

  listen();

  await vi.waitFor(() => expect(emitSettingsStageAsk).toHaveBeenCalledOnce());
});

it("gives her desktop size back when a mover takes her window over", async () => {
  await wire(null);

  await takenOver();

  expect(mocks.settingsVisit.restoreSize).toHaveBeenCalledOnce();
});

it("places her on the newest spot once another holder, such as the Character menu, lets go", async () => {
  await wire(null);

  released();

  expect(mocks.settingsVisit.place).toHaveBeenCalledOnce();
});

it("counts a running launch entrance as busy until it ends", async () => {
  await wire(null, Promise.resolve(), () => true);
  expect(vi.mocked(createSettingsVisit).mock.calls.at(-1)?.[0].isBusy()).toBe(true);

  await wire(null, Promise.resolve(), () => false);
  expect(vi.mocked(createSettingsVisit).mock.calls.at(-1)?.[0].isBusy()).toBe(false);
});
