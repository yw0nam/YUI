// @vitest-environment jsdom
/** A Focus through the real turn core, state reader and pet sources: what a user turn tells the backend, and whether its reply is spoken. */
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock(
  "../../io/voice/tts/audio-player",
  () =>
    ({
      // A clip that starts and is still playing when the test ends.
      createWebAudioSink: () => ({
        play: (
          _wav: ArrayBuffer,
          _onAmplitude: unknown,
          onStart?: (durationMs: number) => void,
        ) => {
          onStart?.(1_000);
          return new Promise<void>(() => {});
        },
        stop: () => {},
      }),
    }) satisfies Partial<typeof import("../../io/voice/tts/audio-player")>,
);
vi.mock(
  "../../io/voice/stt-vad",
  () =>
    ({
      createSttVad: () => ({ start: async () => {}, stop: () => {}, dispose: async () => {} }),
    }) satisfies Partial<typeof import("../../io/voice/stt-vad")>,
);

import { closePetWindows, type Outcome, petWindow } from "./test-helpers";

afterEach(closePetWindows);

it.each([
  ["left on", false, ["Reply 1."], null],
  ["turned off", true, [], "Reply 1."],
] as const)("a user turn in a Focus with her voice %s tells how many items wait, and its reply is written only when it was turned off; the one after it carries the item and is spoken", async (_voice, off, firstSynthesised, firstShown) => {
  vi.useFakeTimers();
  const startedAt = new Date(2026, 5, 15, 10, 0).getTime();
  vi.setSystemTime(startedAt);
  const w = await petWindow();
  // The signals source subscribes to its inbox on a later microtask.
  await vi.advanceTimersByTimeAsync(0);
  const shown = () => {
    const bubble = w.mount.querySelector<HTMLElement>(".yui-bubble")!;
    return bubble.classList.contains("is-visible") ? bubble.textContent : null;
  };
  w.rest.start("focus_25");
  if (off) w.rest.setVoiceOff(true);
  w.signalsSource.offer({
    envelope: {
      source: "n8n",
      event_type: "workflow_done",
      delivery: "batched",
      event_id: "run-1",
      occurred_at: Date.now(),
    },
    items: [{ ok: true }],
    plugin: "n8n",
  });

  w.core.submitUser("hi", []);
  await vi.advanceTimersByTimeAsync(2_000);

  expect(w.told).toEqual([
    {
      doNotDisturb: {
        kind: "focus",
        since: startedAt,
        ends_local: "10:25",
        waiting: 1,
        replies: off ? "written" : "spoken",
      },
      payload: { text: "hi" },
    },
  ]);
  expect(w.synthesised).toEqual(firstSynthesised);
  if (firstShown === null) expect(shown()).toBeNull();
  else expect(shown()).toContain(firstShown);

  w.rest.end();
  w.core.submitUser("done", []);
  await vi.advanceTimersByTimeAsync(2_000);

  expect(w.told[1]).toMatchObject({
    doNotDisturb: undefined,
    payload: { text: "done", signals: [{ items: [{ ok: true }] }] },
  });
  expect(shown()).toBeNull();
  expect(w.synthesised).toEqual([...firstSynthesised, "Reply 2."]);
});

it("a closing turn that lost the connection is sent again during its break, and not after End now", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
  const w = await petWindow(() => "network_drop");
  w.rest.start("focus_25", { now: Date.now() - 60_000 });
  w.rest.end();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(w.told).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(30_000);
  expect(w.told).toHaveLength(2);

  w.rest.end();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(w.told).toHaveLength(2);
  expect(w.core.dispatcher.queue()).toEqual([]);
});

it("a break's end question waiting behind a running reply is not sent once the user starts a Rest", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 10, 0));
  let reply: Outcome | Promise<Outcome> = "ok";
  const w = await petWindow(() => reply);
  // Its 5 min break has 90 s left.
  w.rest.start("focus_25", { now: Date.now() - 30 * 60_000 + 90_000 });
  await vi.advanceTimersByTimeAsync(89_000);

  let settle!: (outcome: Outcome) => void;
  reply = new Promise((resolve) => {
    settle = resolve;
  });
  w.core.submitUser("hi", []);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(w.core.dispatcher.queue().map((env) => env.event_name)).toEqual(["focus.break_ended"]);

  w.rest.start("hour");
  settle("ok");
  await vi.advanceTimersByTimeAsync(1_000);

  expect(w.told.map((turn) => turn.payload)).toEqual([{ text: "hi" }]);
  expect(w.core.dispatcher.queue()).toEqual([]);
});
