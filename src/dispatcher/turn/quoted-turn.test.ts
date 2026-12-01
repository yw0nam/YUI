/**
 * quoted-turn.test.ts — the admitted user turn the bubble quotes, and what was observed of it.
 *
 * A real turn log drives settlement; the surface port is a set of spies.
 */

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { setLocale, t } from "../../ui/i18n";
import type { BusEnvelope } from "../core/event-bus";
import { userEnv } from "../test-helpers";
import { createQuotedTurn, type QuotedTurn, type QuoteSurfaces } from "./quoted-turn";
import { createTurnLog, type TurnLog } from "./turn";

const IMAGE = "data:image/jpeg;base64,x";

function voiceEnv(text: string): BusEnvelope {
  return {
    source: "user_input_source",
    event_name: "user.voice_segment_ready",
    ts: 0,
    payload: { text },
    dnd_override: true,
  };
}

function proactiveEnv(): BusEnvelope {
  return { source: "timer_scheduler", event_name: "proactive.idle", ts: 0 };
}

function scheduleEnv(): BusEnvelope {
  return {
    source: "timer_scheduler",
    event_name: "schedule.morning",
    ts: 0,
    payload: { cue_id: "morning", label: "Morning greeting", context: "", time: "09:00" },
  };
}

function signalsEnv(delivery: "urgent" | "batched"): BusEnvelope {
  return {
    source: "urgent_signal_source",
    event_name: delivery === "urgent" ? "signals.urgent" : "signals.batch",
    ts: 0,
    payload: {
      signals: [
        {
          envelope: {
            source: "ci",
            event_type: "build.failed",
            delivery,
            event_id: "e1",
            occurred_at: 0,
          },
          items: [],
        },
      ],
    },
  };
}

describe("createQuotedTurn", () => {
  let turnLog: TurnLog;
  let surfaces: { [K in keyof QuoteSurfaces]: Mock<NonNullable<QuoteSurfaces[K]>> };
  let quoted: QuotedTurn;

  beforeEach(() => {
    setLocale("en");
    turnLog = createTurnLog();
    surfaces = {
      quoteUser: vi.fn(),
      quoteSignals: vi.fn(),
      quoteTrigger: vi.fn(),
      settleQuote: vi.fn(),
      clearQuote: vi.fn(),
      restoreInput: vi.fn(),
    };
    quoted = createQuotedTurn({ surfaces, turnLog, translate: t });
  });

  function admit(env: BusEnvelope) {
    const turn = turnLog.begin(env);
    quoted.admitted(turn);
    return turn;
  }

  it("quotes an admitted typed turn with its text and image count", () => {
    admit({ ...userEnv("hi"), payload: { text: "hi", images: [IMAGE] } });

    expect(surfaces.quoteUser).toHaveBeenCalledWith({ text: "hi", via: "text", images: 1 });
  });

  it("quotes a turn routed to everyone with its mention", () => {
    admit({ ...userEnv("hi"), payload: { text: "hi", mention: "everyone", send_id: "s1" } });

    expect(surfaces.quoteUser).toHaveBeenCalledWith({
      text: "hi",
      via: "text",
      images: 0,
      mention: "everyone",
    });
  });

  it("quotes an admitted voice turn as voice", () => {
    admit(voiceEnv("hello"));

    expect(surfaces.quoteUser).toHaveBeenCalledWith({ text: "hello", via: "voice", images: 0 });
  });

  it("quotes a routed spoken message as voice", () => {
    admit({ ...userEnv("hello"), payload: { text: "hello", send_id: "s1", via: "voice" } });

    expect(surfaces.quoteUser).toHaveBeenCalledWith({ text: "hello", via: "voice", images: 0 });
  });

  it("an admitted turn the user did not start settles the quote", () => {
    admit(userEnv("hi"));

    admit(proactiveEnv());

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.clearQuote).not.toHaveBeenCalled();
    expect(surfaces.quoteUser).toHaveBeenCalledTimes(1);
  });

  it("a failure before any utterance restores the text and images and clears the quote", () => {
    const turn = admit({ ...userEnv("hi"), payload: { text: "hi", images: [IMAGE] } });

    quoted.failed(turn);

    expect(surfaces.restoreInput).toHaveBeenCalledWith("hi", [IMAGE]);
    expect(surfaces.clearQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.restoreInput.mock.invocationCallOrder[0]).toBeLessThan(
      surfaces.clearQuote.mock.invocationCallOrder[0],
    );
    expect(surfaces.settleQuote).not.toHaveBeenCalled();
  });

  it("names a turn's attached Threads on its quote, and a failure before any utterance puts them back", () => {
    const restoreThreads = vi.fn();
    quoted = createQuotedTurn({ surfaces, turnLog, translate: t, restoreThreads });
    const threads = [
      { id: "gmail:18c2", source: "gmail", title: "Quote reply" },
      { id: "codex:7", source: "codex", title: "Fix the flaky test" },
    ];
    const turn = admit({
      ...userEnv("handle these"),
      payload: { text: "handle these", threads_attached: threads },
    });

    expect(surfaces.quoteUser).toHaveBeenCalledWith({
      text: "handle these",
      via: "text",
      images: 0,
      threads: ["Quote reply", "Fix the flaky test"],
    });

    quoted.failed(turn);

    expect(surfaces.restoreInput).toHaveBeenCalledWith("handle these", []);
    expect(restoreThreads).toHaveBeenCalledExactlyOnceWith(threads);
  });

  it("quotes a Skill command's turn with its name, and a failure before any utterance puts the command back", () => {
    const turn = admit({
      ...userEnv("@Natsume Obsidian vault"),
      payload: {
        text: "@Natsume Obsidian vault",
        skill: { name: "add-plugin", body: "Add a plugin.", args: "Obsidian vault" },
      },
    });

    quoted.failed(turn);

    expect([surfaces.quoteUser.mock.calls, surfaces.restoreInput.mock.calls]).toEqual([
      [[{ text: "@Natsume Obsidian vault", via: "text", images: 0, skill: "add-plugin" }]],
      [["/add-plugin Obsidian vault", []]],
    ]);
  });

  it("a guide turn that fails before any utterance clears the quote and restores nothing", () => {
    const turn = admit({
      ...userEnv("YUI 조작법 알려줘"),
      payload: { text: "YUI 조작법 알려줘", guide: "controls" },
    });

    quoted.failed(turn);

    expect(surfaces.clearQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
  });

  it("a failure after the utterance opened settles the quote and restores nothing", () => {
    const turn = admit(userEnv("hi"));

    quoted.utteranceStart();
    quoted.failed(turn);

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
    expect(surfaces.clearQuote).not.toHaveBeenCalled();
  });

  it("a voice failure before any utterance clears the quote and restores nothing", () => {
    const turn = admit(voiceEnv("hello"));

    quoted.failed(turn);

    expect(surfaces.clearQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
  });

  it("settlement releases the quote once", () => {
    const turn = admit(userEnv("hi"));

    turnLog.settle(turn.id);
    turnLog.setAudioOwed(true);
    turnLog.setAudioOwed(false);

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
  });

  it("a second user turn replaces the quote and the first turn's stale settle is ignored", () => {
    const first = admit(userEnv("one"));
    const second = admit(userEnv("two"));

    turnLog.settle(first.id);
    expect(surfaces.settleQuote).not.toHaveBeenCalled();

    turnLog.settle(second.id);
    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.quoteUser).toHaveBeenLastCalledWith({ text: "two", via: "text", images: 0 });
  });

  it("dispose stops the settlement subscription", () => {
    const turn = admit(userEnv("hi"));

    quoted.dispose();
    turnLog.settle(turn.id);

    expect(surfaces.settleQuote).not.toHaveBeenCalled();
  });

  it.each([
    "urgent",
    "batched",
  ] as const)("%s signal turn shows nothing on admission and its source line on the first utterance", (delivery) => {
    admit(signalsEnv(delivery));

    expect(surfaces.quoteSignals).not.toHaveBeenCalled();
    expect(surfaces.quoteUser).not.toHaveBeenCalled();

    quoted.utteranceStart();
    quoted.utteranceStart();

    expect(surfaces.quoteSignals).toHaveBeenCalledTimes(1);
    expect(surfaces.quoteSignals).toHaveBeenCalledWith([
      { delivery, source: "ci", text: "build.failed" },
    ]);
  });

  it("the turn log settling a quoted signal turn releases it", () => {
    const turn = admit(signalsEnv("urgent"));
    quoted.utteranceStart();

    turnLog.settle(turn.id);

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
  });

  it("a signal turn that fails before any utterance shows and restores nothing", () => {
    const turn = admit(signalsEnv("urgent"));

    quoted.failed(turn);

    expect(surfaces.quoteSignals).not.toHaveBeenCalled();
    expect(surfaces.settleQuote).not.toHaveBeenCalled();
    expect(surfaces.clearQuote).not.toHaveBeenCalled();
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
  });

  it("a signal turn that fails after the utterance settles the quote", () => {
    const turn = admit(signalsEnv("urgent"));
    quoted.utteranceStart();

    quoted.failed(turn);

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.clearQuote).not.toHaveBeenCalled();
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
  });

  it("a proactive turn with no signal groups only settles as before", () => {
    admit(userEnv("hi"));

    admit(proactiveEnv());

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.quoteSignals).not.toHaveBeenCalled();
  });

  it("holds a self-started turn's trigger line and shows it only when the utterance opens", () => {
    admit(scheduleEnv());

    expect(surfaces.quoteTrigger).not.toHaveBeenCalled();

    quoted.utteranceStart();
    quoted.utteranceStart();

    expect(surfaces.quoteTrigger).toHaveBeenCalledExactlyOnceWith("09:00 Morning greeting");
    expect(surfaces.quoteUser).not.toHaveBeenCalled();
  });

  it("settling a trigger turn releases its quote", () => {
    const turn = admit(scheduleEnv());
    quoted.utteranceStart();

    turnLog.settle(turn.id);

    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
  });

  it("a first meeting shows its trigger line, and its signal groups win when it carries them", () => {
    admit({
      source: "os_event_watcher",
      event_name: "time_milestone.first_activity",
      ts: 0,
      payload: { name: "first_activity", local_time: "09:00", last_together: null },
    });
    quoted.utteranceStart();
    expect(surfaces.quoteTrigger).toHaveBeenCalledExactlyOnceWith("First time today");

    admit({
      source: "os_event_watcher",
      event_name: "time_milestone.first_activity",
      ts: 0,
      payload: {
        name: "first_activity",
        local_time: "09:00",
        last_together: null,
        signals: signalsEnv("batched").payload!.signals,
      },
    });
    quoted.utteranceStart();
    expect(surfaces.quoteSignals).toHaveBeenCalledTimes(1);
    expect(surfaces.quoteTrigger).toHaveBeenCalledTimes(1);
  });
});
