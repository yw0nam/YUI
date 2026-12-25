// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "app_started_at") return Date.parse("2026-12-19T09:00:00+09:00");
    if (cmd === "screen_recording_permission") return "granted";
    return undefined;
  }),
}));

import type { ClientContext } from "../../contract";
import { wireStateReader } from "./wire-state-reader";

const NOW = Date.parse("2026-12-19T12:00:00+09:00");

type WiringDeps = Parameters<typeof wireStateReader>[0];

function deps(over: Partial<WiringDeps> = {}): WiringDeps {
  return {
    frontmost: () => undefined,
    rest: () => null,
    mood: () => null,
    relations: (): NonNullable<ClientContext["relations"]> => [],
    together: () => null,
    lastTogether: () => null,
    presets: () => [{ id: "default", name: "Yui" }],
    openIds: () => ["default"],
    selfId: () => "default",
    bubbleMode: () => "voice_only",
    holding: () => null,
    mouth: () => null,
    away: () => null,
    vrm: () => null,
    threads: null,
    footprint: async () => null,
    floorTolerancePx: () => 24,
    noticing: () => ({
      enabled: false,
      paused: false,
      sendConversation: false,
      provider: "google",
      address: { google: "", alibaba: "" },
      accepted: { google: false, alibaba: false },
    }),
    decisionHealth: () => ({ kind: "ok" }),
    ...over,
  };
}

describe("wireStateReader", () => {
  it("binds the late body, voice and place owners to the reader", () => {
    const wiring = wireStateReader(deps());
    const since = NOW - 5 * 60_000;
    const posture = {
      state: "sitting" as const,
      perched_on: { app: "Notes", edge: "top" as const },
    };
    wiring.bindBody(() => ({ posture, since }));
    wiring.bindVoice(() => "unreachable");
    wiring.bindPlace(() => "settings_stage");

    const core = wiring.reader.core(NOW);

    expect(core.body).toEqual({
      posture,
      since,
      for_min: 5,
      place: "settings_stage",
      holding: null,
      mouth: null,
      away: null,
    });
    expect(core.output).toEqual({ voice: "unreachable", bubble: "voice_only" });
  });

  it.each([
    [
      "dozing for 4 min",
      { since: NOW - 4 * 60_000, wokeAt: null },
      { for_min: 4, woke_min_ago: null },
    ],
    [
      "awake for 9 min after a doze of 4",
      { since: NOW - 13 * 60_000, wokeAt: NOW - 9 * 60_000 },
      { for_min: 4, woke_min_ago: 9 },
    ],
  ])("states in the body that she is %s", (_, doze, stated) => {
    const wiring = wireStateReader(deps());
    wiring.bindDoze(() => doze);

    expect(wiring.reader.core(NOW).body.doze).toEqual(stated);
  });

  it("binds the late moving port and omits threads_waiting without a Threads client", async () => {
    const wiring = wireStateReader(deps({ threads: null }));
    wiring.bindMoving(() => true);

    const snapshot = await wiring.reader.read();

    expect(snapshot.body.moving).toBe(true);
    expect(snapshot.threads_waiting).toBeUndefined();
    expect("threads_waiting" in snapshot).toBe(false);
  });

  it("reads decision_model from the noticing settings and the decision health", async () => {
    const wiring = wireStateReader(
      deps({
        noticing: () => ({
          enabled: true,
          paused: false,
          sendConversation: false,
          provider: "alibaba",
          address: { google: "", alibaba: "" },
          accepted: { google: false, alibaba: true },
        }),
        decisionHealth: () => ({ kind: "refused" }),
      }),
    );

    expect((await wiring.reader.read()).decision_model).toBe("refused");
  });
});
