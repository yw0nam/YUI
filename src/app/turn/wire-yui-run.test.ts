/** wire-yui-run.test.ts — a yui_run body write loads through the character menu's swap. */

import { describe, expect, it, vi } from "vitest";
import type { StateSnapshot } from "../../contract";
import { selectionRows } from "../../io/chat/tools/run/selection-rows";
import { createSettingsApi } from "../../io/chat/tools/run/settings-api";
import { createSettingsStores } from "../../settings/settings-stores";
import { selectionPort, wireYuiRun } from "./wire-yui-run";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "app_started_at") return 0;
    if (cmd === "screen_recording_permission") return "granted";
    return undefined;
  }),
}));

const SNAPSHOT: StateSnapshot = {
  time: "2026-12-19T12:00:00+09:00",
  timezone: "Asia/Seoul",
  body: {
    posture: { state: "standing" },
    since: 1_797_000_000_000,
    for_min: 0,
    place: "desktop",
    holding: null,
    mouth: null,
    away: null,
    position: { x: 520, y: 740, monitor: 0 },
    moving: false,
    vrm_id: "carlotta",
    vrm_label: "Carlotta",
  },
  output: { voice: "on", bubble: "always" },
  mood: null,
  relations: [],
  together: null,
  last_together: null,
  characters: [{ name: "Yui", open: true, me: true }],
  running_since: "2026-12-19T09:00:00+09:00",
  permissions: { screen_recording: "granted" },
  decision_model: "off",
};

describe("selectionPort", () => {
  it("a body write reaches swapVrm with the found option", async () => {
    const swapVrm = vi.fn(async () => {});
    const vrm = selectionPort(
      {
        list: () => [
          { id: "yui", url: "/vrms/a.vrm" },
          { id: "kei", url: "/vrms/b.vrm" },
        ],
        getActiveId: () => "yui",
      },
      swapVrm,
    );
    const speaker = selectionPort(
      { list: () => [{ id: "soft" }], getActiveId: () => "soft" },
      vi.fn(async () => {}),
    );
    const settings = createSettingsApi({
      stores: createSettingsStores(),
      request: async () => ({ allow: ["character.body"] }),
      rows: selectionRows({ vrm, speaker }),
    });

    expect(
      await settings.write({ character: { body: "kei" } }, undefined, new AbortController().signal),
    ).toEqual({ "character.body": "ok" });
    expect(swapVrm).toHaveBeenCalledWith({ id: "kei", url: "/vrms/b.vrm" });
  });
});

it("runs every settings write through runAsAgent", async () => {
  const runAsAgent = vi.fn(async (fn: () => Promise<unknown> | unknown) => fn());
  const ports = wireYuiRun({
    stores: createSettingsStores(),
    asks: { put: vi.fn(), remove: vi.fn() },
    name: () => "Yui",
    lastTogether: { get: () => ({ at: null }) },
    mood: { read: () => null },
    together: { read: () => null },
    vrm: {
      vrmSelection: { list: () => [], getActiveId: () => "" },
      swapVrm: vi.fn(async () => {}),
    },
    speaker: {
      speakerSelection: { list: () => [], getActiveId: () => "" },
      swapSpeaker: vi.fn(async () => {}),
    },
    getFillerConfig: () => ({}),
    runAsAgent: runAsAgent as never,
  } as unknown as Parameters<typeof wireYuiRun>[0]);

  const results = await ports.settings.write(
    { bubble: { display: "keep" } },
    undefined,
    new AbortController().signal,
  );

  expect(runAsAgent).toHaveBeenCalledOnce();
  expect(results).toEqual({ "bubble.display": "ok" });
});

it("does not hold runWrite active while waiting on an allow Ask", async () => {
  let active = 0;
  let activeDuringAsk: number | null = null;
  let markAskStarted!: () => void;
  const askStarted = new Promise<void>((resolve) => {
    markAskStarted = resolve;
  });
  let resolveAsk!: (decision: { allow: readonly string[] }) => void;
  const stores = createSettingsStores();
  const settings = createSettingsApi({
    stores,
    request: () => {
      activeDuringAsk = active;
      markAskStarted();
      return new Promise((resolve) => {
        resolveAsk = resolve;
      });
    },
    runWrite: async (fn) => {
      active++;
      try {
        return await fn();
      } finally {
        active--;
      }
    },
  });

  const pending = settings.write(
    { privacy: { screen_requests: true } },
    "need screen",
    new AbortController().signal,
  );
  await askStarted;

  expect(activeDuringAsk).toBe(0);
  expect(active).toBe(0);

  resolveAsk({ allow: ["privacy.screen_requests"] });
  expect(await pending).toEqual({ "privacy.screen_requests": "ok" });
  expect(active).toBe(0);
});

it("exposes a filler emotion row to settings.read() and help()", async () => {
  const ports = wireYuiRun({
    stores: createSettingsStores(),
    asks: { put: vi.fn(), remove: vi.fn() },
    name: () => "Yui",
    state: { read: async () => SNAPSHOT },
    vrm: {
      vrmSelection: { list: () => [], getActiveId: () => "" },
      swapVrm: vi.fn(async () => {}),
    } as never,
    speaker: {
      speakerSelection: { list: () => [], getActiveId: () => "" },
      swapSpeaker: vi.fn(async () => {}),
    } as never,
    getFillerConfig: () => ({ emotions: { first: "sleepy" } }),
  });

  expect(ports.settings.read().voice).toMatchObject({
    filler: { emotions: { first: "sleepy" } },
  });
  expect(ports.help([])).toContain("first: FillerEmotion | null;");
});

it("reads yui.state.read() from the shared StateSnapshot reader", async () => {
  const read = vi.fn(async () => SNAPSHOT);
  const ports = wireYuiRun({
    stores: createSettingsStores(),
    asks: { put: vi.fn(), remove: vi.fn() },
    name: () => "Yui",
    state: { read },
    vrm: {
      vrmSelection: { list: () => [], getActiveId: () => "" },
      swapVrm: vi.fn(async () => {}),
    } as never,
    speaker: {
      speakerSelection: { list: () => [], getActiveId: () => "" },
      swapSpeaker: vi.fn(async () => {}),
    } as never,
    getFillerConfig: () => ({}),
  });

  await expect(ports.state()).resolves.toEqual(SNAPSHOT);
  expect(read).toHaveBeenCalledOnce();
});
