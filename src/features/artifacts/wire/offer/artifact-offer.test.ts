import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../../contract";
import type {
  SpeechAction,
  SpeechActionOptions,
} from "../../../../io/bridge/message/message-remote";
import { setLocale } from "../../../../ui/i18n";
import type { ShowArtifactInput } from "../../io/artifact-types";
import type { ArtifactShowResult } from "../../io/window/artifact-window";
import { createArtifactOffer } from "./artifact-offer";

const INPUT: ShowArtifactInput = {
  title: "Plan",
  kind: "markdown",
  content: "# Plan",
  open: false,
};

const OFFER_ERROR = "open false works once per break, on the reply to a Focus that ended";
const REFUSAL = "error: a Focus is running; keep the sheet and offer it when the Focus ends";
const NO_OFFERED_SHEET = "no offered sheet has this id; send title, kind and content";

function setup() {
  const ends = new Set<(identity: UtteranceIdentity, ended: "complete" | "interrupted") => void>();
  const rests = new Set<() => void>();
  const eventNames = new Map<string, string>();
  const unsolicited = new Set<string>();
  let brk: { focusStartedAt: number } | null = { focusStartedAt: 1000 };
  let focusOn = false;
  const calls: { actions: readonly SpeechAction[]; opts: SpeechActionOptions | undefined }[] = [];
  const surfaces = {
    showSpeechActions: vi.fn((actions: readonly SpeechAction[], opts?: SpeechActionOptions) => {
      calls.push({ actions, opts });
    }),
    hideSpeech: vi.fn(),
  };
  const info = vi.fn();
  const warn = vi.fn();
  const show = vi.fn(
    async (_input: ShowArtifactInput): Promise<ArtifactShowResult> => ({
      id: "a1",
      updated: false,
    }),
  );
  const turns = {
    identity: (turnId: string): UtteranceIdentity => ({
      turn_id: turnId,
      event_name: eventNames.get(turnId) ?? "focus.ended",
    }),
    isUnsolicited: (turnId: string) => unsolicited.has(turnId),
  };
  const activeHours = {
    focusBreak: () => brk,
    isFocusOn: () => focusOn,
    subscribeRest: (cb: () => void) => {
      rests.add(cb);
      return () => {
        rests.delete(cb);
      };
    },
  };
  const voice = {
    onUtteranceEnd: (
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ) => {
      ends.add(cb);
      return () => {
        ends.delete(cb);
      };
    },
  };
  const offer = createArtifactOffer({
    show,
    turns,
    activeHours,
    voice,
    surfaces,
    log: { info, warn },
  });
  return {
    offer,
    show,
    info,
    warn,
    surfaces,
    setBreak: (next: { focusStartedAt: number } | null) => {
      brk = next;
    },
    setFocusOn: (on: boolean) => {
      focusOn = on;
    },
    setUnsolicited: (turnId: string, on: boolean) => {
      if (on) unsolicited.add(turnId);
      else unsolicited.delete(turnId);
    },
    setEvent: (turnId: string, eventName: string) => {
      eventNames.set(turnId, eventName);
    },
    end: (identity: UtteranceIdentity, ended: "complete" | "interrupted" = "complete") => {
      for (const cb of ends) cb(identity, ended);
    },
    tickRest: () => {
      for (const cb of rests) cb();
    },
    makeOffer: (turnId = "t1"): string => {
      const result = offer.offer(INPUT, turnId);
      expect(result).toEqual({ id: expect.stringMatching(/\S+/) });
      return "id" in result ? result.id : "";
    },
    trace: () => calls.map(({ actions, opts }) => ({ labels: actions.map((a) => a.label), opts })),
    press: (label: string) => {
      const last = calls.at(-1);
      last?.actions.find((a) => a.label === label)?.onClick();
    },
  };
}

const LINE: UtteranceIdentity = { turn_id: "t1", event_name: "focus.ended" };
const OPTIONS: SpeechActionOptions = { for: LINE, expiresMs: 60_000 };
const BUTTONS = ["Show it", "Not now"];

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("Show it opens the held sheet with the offered id, hides the bubble and logs the open", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Show it");
  s.press("Show it");
  s.setBreak(null);
  s.tickRest();
  await Promise.resolve();

  expect({
    trace: s.trace(),
    show: s.show.mock.calls,
    hide: s.surfaces.hideSpeech.mock.calls.length,
    log: s.info.mock.calls,
  }).toEqual({
    trace: [{ labels: BUTTONS, opts: OPTIONS }],
    show: [[{ ...INPUT, artifact_id: id }]],
    hide: 1,
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "button" }],
    ],
  });
});

it("Not now hides the bubble and drops the offer", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Not now");

  expect({
    hide: s.surfaces.hideSpeech.mock.calls.length,
    show: s.show.mock.calls.length,
    log: s.info.mock.calls,
  }).toEqual({
    hide: 1,
    show: 0,
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "not_now" }],
    ],
  });
});

it("the offer expires 60 s after the buttons show", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  vi.advanceTimersByTime(60_000);
  const beforeLine = [...s.info.mock.calls];
  s.end(LINE);
  vi.advanceTimersByTime(59_999);
  const beforeExpiry = [...s.info.mock.calls];
  vi.advanceTimersByTime(1);

  expect({
    beforeLine,
    beforeExpiry,
    afterExpiry: s.info.mock.calls,
    trace: s.trace(),
  }).toEqual({
    beforeLine: [["artifact_offered", { id, turn_id: "t1" }]],
    beforeExpiry: [["artifact_offered", { id, turn_id: "t1" }]],
    afterExpiry: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_expired", { id }],
    ],
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: [], opts: { for: LINE } },
    ],
  });
});

it("the break's end drops the offer and takes its buttons away", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.setBreak(null);
  s.tickRest();

  expect({ trace: s.trace(), log: s.info.mock.calls }).toEqual({
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: [], opts: { for: LINE } },
    ],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "break_stopped" }],
    ],
  });
});

it("a session reset drops the held offer", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.offer.reset();

  expect(s.info.mock.calls).toEqual([
    ["artifact_offered", { id, turn_id: "t1" }],
    ["artifact_offer_dropped", { id, reason: "reset" }],
  ]);
});

it("a minute tick of the same break drops nothing", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.tickRest();
  s.press("Show it");
  await Promise.resolve();

  expect({ show: s.show.mock.calls, log: s.info.mock.calls }).toEqual({
    show: [[{ ...INPUT, artifact_id: id }]],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "button" }],
    ],
  });
});

it("buttons show at once when the call arrives after the line ended complete", () => {
  const s = setup();
  s.end(LINE);
  const id = s.makeOffer("t1");

  expect(s.trace()).toEqual([{ labels: BUTTONS, opts: OPTIONS }]);
  expect(s.info.mock.calls).toEqual([["artifact_offered", { id, turn_id: "t1" }]]);
});

it("the line ending complete again shows the buttons again for the time left", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  vi.advanceTimersByTime(20_000);
  s.end(LINE);
  vi.advanceTimersByTime(39_999);
  const beforeExpiry = [...s.info.mock.calls];
  vi.advanceTimersByTime(1);

  expect({ trace: s.trace(), beforeExpiry, log: s.info.mock.calls }).toEqual({
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: BUTTONS, opts: { for: LINE, expiresMs: 40_000 } },
      { labels: [], opts: { for: LINE } },
    ],
    beforeExpiry: [["artifact_offered", { id, turn_id: "t1" }]],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_expired", { id }],
    ],
  });
});

it("an interrupted line shows no buttons and logs the interrupted drop", () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE, "interrupted");
  s.end(LINE);
  s.setBreak(null);
  s.tickRest();

  expect({ trace: s.trace(), log: s.info.mock.calls }).toEqual({
    trace: [],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "interrupted" }],
    ],
  });
});

it("a second offer in the same break is refused and the next break's is accepted", () => {
  const s = setup();
  s.makeOffer("t1");
  s.end(LINE);
  s.setEvent("t2", "focus.ended");
  const second = s.offer.offer(INPUT, "t2");
  s.setBreak({ focusStartedAt: 2000 });
  s.tickRest();
  s.setEvent("t3", "focus.ended");
  const third = s.offer.offer(INPUT, "t3");

  expect({ second, third }).toEqual({
    second: { error: OFFER_ERROR },
    third: { id: expect.stringMatching(/\S+/) },
  });
});

it("a retry focus.ended turn replaces an offer whose buttons never showed", async () => {
  const s = setup();
  const first = s.makeOffer("t1");
  s.setEvent("t2", "focus.ended");
  const retry = s.offer.offer(INPUT, "t2");
  const retryId = "id" in retry ? retry.id : "none";
  s.end({ turn_id: "t2", event_name: "focus.ended" });
  await s.offer.show({ ...INPUT, artifact_id: first });

  expect({ retry, trace: s.trace(), log: s.info.mock.calls }).toEqual({
    retry: { id: expect.stringMatching(/\S+/) },
    trace: [
      {
        labels: BUTTONS,
        opts: { for: { turn_id: "t2", event_name: "focus.ended" }, expiresMs: 60_000 },
      },
    ],
    log: [
      ["artifact_offered", { id: first, turn_id: "t1" }],
      ["artifact_offered", { id: retryId, turn_id: "t2" }],
    ],
  });
});

it("rejects open false without a turn id, on another event, or with no break", () => {
  const s = setup();
  const noTurnId = s.offer.offer(INPUT, undefined);
  s.setEvent("t2", "signals.catchup");
  const otherEvent = s.offer.offer(INPUT, "t2");
  s.setBreak(null);
  const noBreak = s.offer.offer(INPUT, "t1");

  expect([noTurnId, otherEvent, noBreak]).toEqual([
    { error: OFFER_ERROR },
    { error: OFFER_ERROR },
    { error: OFFER_ERROR },
  ]);
});

it("refuses an unsolicited turn during a Focus, and neither a user's turn nor a turn outside a Focus", () => {
  const s = setup();
  s.setFocusOn(true);
  s.setUnsolicited("t1", true);
  const unsolicitedTurn = s.offer.refusal("t1");
  const userTurn = s.offer.refusal("t2");
  s.setFocusOn(false);
  const outsideFocus = s.offer.refusal("t1");
  const noTurnId = s.offer.refusal(undefined);

  expect([unsolicitedTurn, userTurn, outsideFocus, noTurnId]).toEqual([REFUSAL, null, null, null]);
});

it.each([
  ["before the 60 s", 0],
  ["after the 60 s", 60_000],
])("a spoken yes %s logs via turn and takes the buttons away", async (_when, advanceMs) => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  vi.advanceTimersByTime(advanceMs);
  await s.offer.show({ ...INPUT, artifact_id: id });
  const expired: [string, unknown][] = advanceMs > 0 ? [["artifact_offer_expired", { id }]] : [];
  const cleared: { labels: string[]; opts: SpeechActionOptions }[] =
    advanceMs > 0 ? [{ labels: [], opts: { for: LINE } }] : [];

  expect({ trace: s.trace(), log: s.info.mock.calls }).toEqual({
    trace: [{ labels: BUTTONS, opts: OPTIONS }, ...cleared, { labels: [], opts: { for: LINE } }],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ...expired,
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });
});

it("logs a failed open and no opened line when Show it fails", async () => {
  const s = setup();
  s.show.mockResolvedValueOnce({ error: "couldn't open artifact window" });
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Show it");
  await Promise.resolve();

  expect({
    hide: s.surfaces.hideSpeech.mock.calls.length,
    log: s.info.mock.calls,
    warn: s.warn.mock.calls,
  }).toEqual({
    hide: 1,
    log: [["artifact_offered", { id, turn_id: "t1" }]],
    warn: [["artifact_offer_open_failed", { id, error: "couldn't open artifact window" }]],
  });
});

it("a later spoken yes logs the open after Show it failed", async () => {
  const s = setup();
  s.show.mockResolvedValueOnce({ error: "couldn't open artifact window" });
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Show it");
  await Promise.resolve();
  await s.offer.show({ ...INPUT, artifact_id: id });

  expect({ trace: s.trace(), log: s.info.mock.calls }).toEqual({
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: [], opts: { for: LINE } },
    ],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });
});

it("a spoken yes before the buttons refuses a second offer in the same break", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  await s.offer.show({ ...INPUT, artifact_id: id });
  s.end(LINE);
  s.setEvent("t2", "focus.ended");
  const second = s.offer.offer(INPUT, "t2");

  expect({ second, trace: s.trace(), log: s.info.mock.calls }).toEqual({
    second: { error: OFFER_ERROR },
    trace: [{ labels: [], opts: { for: LINE } }],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });
});

it("an offer after an interrupted line is accepted", () => {
  const s = setup();
  const first = s.makeOffer("t1");
  s.end(LINE, "interrupted");
  s.setEvent("t2", "focus.ended");
  const next = s.offer.offer(INPUT, "t2");
  const nextId = "id" in next ? next.id : "none";
  s.end({ turn_id: "t2", event_name: "focus.ended" });

  expect({ next, trace: s.trace(), log: s.info.mock.calls }).toEqual({
    next: { id: expect.stringMatching(/\S+/) },
    trace: [
      {
        labels: BUTTONS,
        opts: { for: { turn_id: "t2", event_name: "focus.ended" }, expiresMs: 60_000 },
      },
    ],
    log: [
      ["artifact_offered", { id: first, turn_id: "t1" }],
      ["artifact_offer_dropped", { id: first, reason: "interrupted" }],
      ["artifact_offered", { id: nextId, turn_id: "t2" }],
    ],
  });
});

it("a spoken yes for an offer of an earlier break does nothing", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.setBreak({ focusStartedAt: 2000 });
  await s.offer.show({ ...INPUT, artifact_id: id });

  expect({ trace: s.trace(), log: s.info.mock.calls }).toEqual({
    trace: [],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "break_stopped" }],
    ],
  });
});

it("a failed Show it keeps the sheet for an id-only call", async () => {
  const s = setup();
  s.show.mockResolvedValueOnce({ error: "couldn't open artifact window" });
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Show it");
  await vi.advanceTimersByTimeAsync(0);
  const result = await s.offer.openOffered(id);

  expect({ result, shown: s.show.mock.calls.at(-1), log: s.info.mock.calls.at(-1) }).toEqual({
    result: { id: "a1", updated: false },
    shown: [{ ...INPUT, artifact_id: id }],
    log: ["artifact_offer_opened", { id, via: "turn" }],
  });
});

it.each([
  ["Show it", "button"],
  ["the id-only call", "turn"],
])("%s opening first makes the other share that one open", async (first, via) => {
  const s = setup();
  const pending: ((result: ArtifactShowResult) => void)[] = [];
  s.show.mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(resolve);
      }),
  );
  const id = s.makeOffer("t1");
  s.end(LINE);
  const [button] = s.surfaces.showSpeechActions.mock.calls[0][0];
  if (first === "Show it") button.onClick();
  const words = s.offer.openOffered(id);
  if (first !== "Show it") button.onClick();
  for (const finish of pending) finish({ id: "a1", updated: false });
  await vi.advanceTimersByTimeAsync(0);

  expect({
    words: await words,
    shows: s.show.mock.calls.length,
    warn: s.warn.mock.calls,
    log: s.info.mock.calls,
  }).toEqual({
    words: { id: "a1", updated: false },
    shows: 1,
    warn: [],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via }],
    ],
  });
});

it("Not now does nothing once the sheet is opening", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  const [, notNow] = s.surfaces.showSpeechActions.mock.calls[0][0];
  const words = s.offer.openOffered(id);
  notNow.onClick();
  await words;

  expect(s.info.mock.calls).toEqual([
    ["artifact_offered", { id, turn_id: "t1" }],
    ["artifact_offer_opened", { id, via: "turn" }],
  ]);
});

it("a disposed offer hears no line end, no break end and no timer", () => {
  const s = setup();
  s.makeOffer("t1");
  s.end(LINE);
  s.offer.dispose();
  const before = [s.trace().length, s.info.mock.calls.length];
  s.end(LINE);
  s.setBreak(null);
  s.tickRest();
  vi.advanceTimersByTime(60_000);

  expect([s.trace().length, s.info.mock.calls.length]).toEqual(before);
});

it.each([
  ["before the 60 s", 0],
  ["after the 60 s", 60_000],
])("an id-only call %s opens the held sheet, logs via turn and takes the buttons away", async (_when, advanceMs) => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  vi.advanceTimersByTime(advanceMs);
  const result = await s.offer.openOffered(id);
  const expired: { labels: string[]; opts: SpeechActionOptions }[] =
    advanceMs > 0 ? [{ labels: [], opts: { for: LINE } }] : [];
  const expiredLog: [string, unknown][] = advanceMs > 0 ? [["artifact_offer_expired", { id }]] : [];

  expect({
    result,
    show: s.show.mock.calls,
    trace: s.trace(),
    log: s.info.mock.calls,
  }).toEqual({
    result: { id: "a1", updated: false },
    show: [[{ ...INPUT, artifact_id: id }]],
    trace: [{ labels: BUTTONS, opts: OPTIONS }, ...expired, { labels: [], opts: { for: LINE } }],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ...expiredLog,
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });
});

it("an id-only call after Not now answers no offered sheet", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.press("Not now");
  const result = await s.offer.openOffered(id);

  expect({
    result,
    show: s.show.mock.calls.length,
    trace: s.trace(),
    log: s.info.mock.calls,
  }).toEqual({
    result: { error: NO_OFFERED_SHEET },
    show: 0,
    trace: [{ labels: BUTTONS, opts: OPTIONS }],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "not_now" }],
    ],
  });
});

it("an id-only call after the break answers no offered sheet", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  s.setBreak(null);
  s.tickRest();
  const result = await s.offer.openOffered(id);

  expect({
    result,
    show: s.show.mock.calls.length,
    trace: s.trace(),
    log: s.info.mock.calls,
  }).toEqual({
    result: { error: NO_OFFERED_SHEET },
    show: 0,
    trace: [
      { labels: BUTTONS, opts: OPTIONS },
      { labels: [], opts: { for: LINE } },
    ],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_dropped", { id, reason: "break_stopped" }],
    ],
  });
});

it("a second id-only call answers no offered sheet", async () => {
  const s = setup();
  const id = s.makeOffer("t1");
  s.end(LINE);
  const first = await s.offer.openOffered(id);
  const second = await s.offer.openOffered(id);

  expect({
    first,
    second,
    show: s.show.mock.calls,
    log: s.info.mock.calls,
  }).toEqual({
    first: { id: "a1", updated: false },
    second: { error: NO_OFFERED_SHEET },
    show: [[{ ...INPUT, artifact_id: id }]],
    log: [
      ["artifact_offered", { id, turn_id: "t1" }],
      ["artifact_offer_opened", { id, via: "turn" }],
    ],
  });
});
