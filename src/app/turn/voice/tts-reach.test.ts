import { describe, expect, it, vi } from "vitest";
import type { ServerCheck } from "../../../io/http/server-check";
import type { VoiceListOutcome } from "../../../io/voice/voices/voice-list-refresh";
import * as ttsReach from "./tts-reach";
import { createTtsReach } from "./tts-reach";

/** A voice list refresh whose requests settle when the test says so. */
function heldRefresh() {
  const pending: ((outcome: VoiceListOutcome) => void)[] = [];
  const refreshVoiceList = vi.fn(
    () => new Promise<VoiceListOutcome>((resolve) => pending.push(resolve)),
  );
  return {
    refreshVoiceList,
    settle: (outcome: VoiceListOutcome) => {
      for (const resolve of pending.splice(0)) resolve(outcome);
    },
  };
}

describe("createTtsReach", () => {
  it.each([
    ["an unreachable", false, { kind: "unreachable" }],
    ["a timed-out", false, { kind: "timeout" }],
    ["an ok", true, { kind: "ok" }],
    ["an HTTP error", true, { kind: "http", status: 500 }],
    ["no (null)", true, null],
  ] as const)("reconnect reads %s check as reached: %s", async (_l, reached, result) => {
    const reach = createTtsReach({
      refreshVoiceList: vi.fn(),
      checkTtsServer: async () => result as ServerCheck | null,
    });
    const seen: string[] = [];
    reach.onReach((r) => seen.push(r));

    await expect(reach.reconnect()).resolves.toBe(reached);
    expect(seen).toEqual([reached ? "ok" : "unreachable"]);
  });

  it("reconnect waits for a voice list retry in flight instead of checking again", async () => {
    const held = heldRefresh();
    const checkTtsServer = vi.fn(async () => ({ kind: "ok" }) as const);
    const reach = createTtsReach({ refreshVoiceList: held.refreshVoiceList, checkTtsServer });
    void reach.ensureSpeaker(
      () => false,
      () => true,
    );

    const reconnected = reach.reconnect();
    held.settle({ kind: "timeout" });

    await expect(reconnected).resolves.toBe(false);
    expect(checkTtsServer).not.toHaveBeenCalled();
  });

  it("clear leaves a voice list retry in flight to its callers", async () => {
    const held = heldRefresh();
    const reach = createTtsReach({
      refreshVoiceList: held.refreshVoiceList,
      checkTtsServer: async () => null,
    });
    const first = reach.ensureSpeaker(
      () => false,
      () => true,
    );

    reach.clear();
    const second = reach.ensureSpeaker(
      () => false,
      () => true,
    );
    held.settle({ kind: "ok" });

    await Promise.all([first, second]);
    expect(held.refreshVoiceList).toHaveBeenCalledOnce();
  });
});

describe("createTtsReach voice missing", () => {
  it("keeps the voice missing while the next sentence asks the list again", async () => {
    const held = heldRefresh();
    const reach = createTtsReach({
      refreshVoiceList: held.refreshVoiceList,
      checkTtsServer: async () => null,
    });
    const noVoice = () => false;
    const hasUrl = () => true;
    const first = reach.ensureSpeaker(noVoice, hasUrl);
    held.settle({ kind: "ok" });
    await first;

    void reach.ensureSpeaker(noVoice, hasUrl);

    expect(reach.isVoiceMissing()).toBe(true);
  });

  it("forgets the missing voice once a sentence finds her voice", async () => {
    const reach = createTtsReach({
      refreshVoiceList: async () => ({ kind: "ok" }),
      checkTtsServer: async () => null,
    });
    const hasUrl = () => true;
    await reach.ensureSpeaker(() => false, hasUrl);

    await reach.ensureSpeaker(() => true, hasUrl);

    expect(reach.isVoiceMissing()).toBe(false);
  });
});

describe("voiceOutputOf", () => {
  it.each([
    [
      "off when TTS is disabled",
      { enabled: false, hasUrl: true, reachable: true, noVoice: false },
      "off",
    ],
    [
      "off when no TTS URL is set",
      { enabled: true, hasUrl: false, reachable: true, noVoice: false },
      "off",
    ],
    [
      "on when enabled, addressed and reachable",
      { enabled: true, hasUrl: true, reachable: true, noVoice: false },
      "on",
    ],
    [
      "unreachable when enabled and addressed but the server did not answer",
      { enabled: true, hasUrl: true, reachable: false, noVoice: false },
      "unreachable",
    ],
    [
      "off when the last sentence found no voice for her",
      { enabled: true, hasUrl: true, reachable: true, noVoice: true },
      "off",
    ],
    [
      "unreachable when the server did not answer and no voice was found",
      { enabled: true, hasUrl: true, reachable: false, noVoice: true },
      "unreachable",
    ],
  ] as const)("reports %s", (_name, input, expected) => {
    expect(ttsReach.voiceOutputOf?.(input)).toBe(expected);
  });
});
