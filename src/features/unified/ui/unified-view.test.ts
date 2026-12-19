// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageSurfaceOp } from "../../../io/bridge/message/surface-ops";
import type { UserTurnRouted } from "../../../io/bridge/settings-bridge";
import type { ChatHistoryEntry } from "../../../io/chat/conversation/chat-history-store";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { setLocale } from "../../../ui/i18n";
import { createUnifiedView } from "./unified-view";

vi.mock("../../../ui/surfaces/surfaces.css", () => ({}));
vi.mock("./unified-window.css", () => ({}));

const T = 1_789_365_900_000;

let transcripts: Record<string, ChatHistoryEntry[]>;
let routed: UserTurnRouted[];
let stops: number;
let nextId: number;
let focusWindow: ReturnType<typeof vi.fn<() => Promise<void>>>;
let startDragging: ReturnType<typeof vi.fn<() => void>>;
let view: ReturnType<typeof createUnifiedView>;

let cast: PresetEntry[];

const CAST = [
  { id: "perlica", name: "Perlica", thumbnail: "asset://perlica.png" },
  { id: "natsume", name: "Natsume" },
];

function mount(): void {
  document.body.innerHTML = '<div id="app"></div>';
  focusWindow = vi.fn(async () => {});
  startDragging = vi.fn();
  view = createUnifiedView({
    mount: document.querySelector("#app")!,
    cast: () => cast,
    transcripts: () => cast.map((c) => ({ ...c, entries: transcripts[c.id] ?? [] })),
    mainId: () => "perlica",
    now: () => T,
    randomId: () => `send-${++nextId}`,
    focusWindow,
    closeWindow: () => {},
    startDragging,
  });
  routed = [];
  stops = 0;
  view.onRoute((e) => routed.push(e));
  view.onStop(() => stops++);
  view.refresh();
}

const field = () => document.querySelector<HTMLTextAreaElement>(".yui-uc__dock .yui-input__field")!;
const stream = (preset: string, op: MessageSurfaceOp) => view.speechStream({ preset, op });
const castRadios = () => [...document.querySelectorAll<HTMLElement>(".yui-uc__cast [role=radio]")];
const pick = (i: number) => castRadios()[i]!.click();
const recipients = () => castRadios().map((r) => [r.textContent, r.getAttribute("aria-checked")]);
const chipStates = () =>
  [...document.querySelectorAll<HTMLElement>(".yui-uc__chip[data-state]")].map(
    (c) => c.dataset.state,
  );
const boxText = () => document.querySelector(".yui-bubble__text")?.textContent;

function type(text: string): void {
  field().value = text;
  field().dispatchEvent(new Event("input", { bubbles: true }));
}
function press(key: string): void {
  field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

beforeEach(() => {
  transcripts = {
    perlica: [{ role: "assistant", text: "Hello.", ts: T - 110_000, turn_id: "1" }],
    natsume: [{ role: "assistant", text: "Yes.", ts: T - 50_000, turn_id: "3" }],
  };
  cast = CAST;
  nextId = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
  }));
});

afterEach(() => {
  view?.dispose();
  setLocale("en");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("unified view — sending", () => {
  it("routes a typed message to the last speaker", () => {
    mount();

    type("hi");
    press("Enter");

    expect(routed).toEqual([{ sendId: "send-1", to: "natsume", text: "hi" }]);
  });

  it("routes a spoken message like a typed one, marked as spoken", () => {
    mount();

    view.voiceSegment("hi");

    expect(routed).toEqual([{ sendId: "send-1", to: "natsume", text: "hi", via: "voice" }]);
  });

  it("routes a spoken message to the checked recipient: a typed @name in the field", () => {
    mount();

    type("@perlica ");
    view.voiceSegment("hello");

    expect(routed).toEqual([
      {
        sendId: "send-1",
        to: "perlica",
        text: "@Perlica hello",
        via: "voice",
        mention: "character",
      },
    ]);
  });

  it.each([
    { field: "@perlica ", rest: "" },
    { field: "@perlica tell me", rest: "tell me" },
  ])("a spoken send consumes the field's leading @name, leaving the rest (%j)", ({
    field: text,
    rest,
  }) => {
    mount();

    type(text);
    view.voiceSegment("hi");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "@Perlica hi", via: "voice", mention: "character" },
    ]);
    expect(field().value).toBe(rest);
  });

  it("a spoken send with a picked chip leaves the field as it is", () => {
    mount();

    pick(0);
    type("draft");
    view.voiceSegment("hi");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "@Perlica hi", via: "voice", mention: "character" },
    ]);
    expect(field().value).toBe("draft");
  });

  it("a spoken send with no pick and no typed @name equals the typed send of the same text but via", () => {
    mount();

    type("hi");
    press("Enter");
    const typed = routed[0]!;
    view.turnDone({ sendId: "send-1", preset: typed.to });

    view.voiceSegment("hi");

    expect(routed[1]).toEqual({ ...typed, sendId: "send-2", via: "voice" });
  });

  it("puts a spoken message that arrives during a send into the field, unsent and unfocused", () => {
    mount();
    type("hi");
    press("Enter");
    field().blur();

    view.voiceSegment("wait");
    view.voiceSegment("and this");

    expect(routed).toHaveLength(1);
    expect(field().value).toBe("wait and this");
    expect(document.activeElement).not.toBe(field());
  });

  it("checks the fallback recipient, then the one a typed @name or a click picks, and names it in the placeholder", () => {
    mount();
    expect(recipients()).toEqual([
      ["Perlica", "false"],
      ["Natsume", "true"],
      ["everyone", "false"],
    ]);
    expect(field().placeholder).toBe("Say something to Natsume…");

    type("@perlica hi");
    expect(recipients()[0]).toEqual(["Perlica", "true"]);
    expect(field().placeholder).toBe("Say something to Perlica…");

    type("");
    pick(2);
    expect(recipients()[2]).toEqual(["everyone", "true"]);
    expect(field().placeholder).toBe("Say something to everyone…");

    setLocale("ko");
    expect(field().placeholder).toBe("모두에게 말 걸기…");
  });

  it("an arrow key on the cast row picks and keeps focus there, off the field", () => {
    mount();
    let fieldFocused = 0;
    field().addEventListener("focus", () => fieldFocused++);
    castRadios()[1]!.focus();

    castRadios()[1]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }),
    );

    expect(recipients()[0]).toEqual(["Perlica", "true"]);
    expect((document.activeElement as HTMLElement).dataset.id).toBe("perlica");
    expect(fieldFocused).toBe(0);
  });

  it("routes to the recipient a click picked, with its mention in the text", () => {
    mount();
    pick(0);

    type("hello");
    press("Enter");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "@Perlica hello", mention: "character" },
    ]);
    expect(recipients()[0]).toEqual(["Perlica", "true"]);

    view.turnDone({ sendId: "send-1", preset: "perlica" });
    expect(recipients()[1]).toEqual(["Natsume", "true"]);
  });

  it("checks everyone while an everyone send runs, then the last speaker without a refresh", () => {
    mount();
    pick(2);
    type("hi");
    press("Enter");
    const [first, second] =
      routed[0]!.to === "perlica" ? ["perlica", "natsume"] : ["natsume", "perlica"];

    view.turnDone({ sendId: "send-1", preset: first! });
    expect(recipients()[2]).toEqual(["everyone", "true"]);

    transcripts.perlica!.push({ role: "assistant", text: "Me.", ts: T - 1_000, turn_id: "9" });
    view.turnDone({ sendId: "send-1", preset: second! });
    expect(recipients()[0]).toEqual(["Perlica", "true"]);
  });

  it("checks a pick made while an everyone send runs, and names it in the placeholder", () => {
    mount();
    pick(2);
    type("hi");
    press("Enter");

    pick(0);

    expect(recipients()[0]).toEqual(["Perlica", "true"]);
    expect(field().placeholder).toBe("Say something to Perlica…");
  });

  it("routes everyone one character at a time", () => {
    mount();
    pick(2);
    type("hi");
    press("Enter");
    expect(routed).toHaveLength(1);
    const first = routed[0]!.to;

    view.turnDone({ sendId: "send-1", preset: first });

    expect(routed[1]).toMatchObject({
      sendId: "send-1",
      to: first === "perlica" ? "natsume" : "perlica",
      text: "@everyone hi",
      mention: "everyone",
    });
  });

  it("Tab picks the highlighted @ option", () => {
    mount();

    type("@per");
    press("Tab");
    type("hi");
    press("Enter");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "@Perlica hi", mention: "character" },
    ]);
  });
});

describe("unified view — attached Threads", () => {
  const A = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
  const B = { id: "codex:7", source: "codex", title: "Fix the flaky test" };
  const HINT =
    "Attached Threads go to Perlica, the character who can read them. Remove them to pick someone else.";
  const disabled = () => castRadios().map((r) => (r as HTMLButtonElement).disabled);
  const hint = () => document.querySelector<HTMLElement>(".yui-uc__threads-hint");
  const error = () => document.querySelector(".yui-uc__dock .yui-input__error")?.textContent;

  it("while main's Threads are attached, offers only main, refuses a typed @name for anyone else, and sends voice to main; free again once none are", () => {
    mount();
    stream("perlica", { op: "threads", threads: [A] });

    expect(disabled()).toEqual([false, true, true]);
    expect(recipients()[0]).toEqual(["Perlica", "true"]);
    expect(hint()?.hidden).toBe(false);
    expect(hint()?.textContent).toBe(HINT);
    view.voiceSegment("hello");
    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "hello", via: "voice", threads: [A] },
    ]);
    view.turnDone({ sendId: "send-1", preset: "perlica" });

    castRadios()[0]!.focus();
    castRadios()[0]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
    );
    expect((document.activeElement as HTMLElement).dataset.id).toBe("perlica");

    for (const text of ["@natsume look", "@everyone look", "@all look"]) {
      type(text);
      press("Enter");
      expect(field().value).toBe(text);
      expect(error()).toBe(HINT);
    }
    expect(routed).toHaveLength(1);

    stream("perlica", { op: "threads", threads: [] });
    expect(disabled()).toEqual([false, false, false]);
    expect(hint()?.hidden).toBe(true);
    pick(1);
    type("look");
    press("Enter");
    expect(routed[1]).toMatchObject({ to: "natsume", text: "@Natsume look", mention: "character" });
  });

  it("sends main's attached Threads with a spoken message too, leaving a typed @name for someone else in the field", () => {
    mount();
    stream("perlica", { op: "threads", threads: [A] });
    type("@natsume ");

    view.voiceSegment("hello");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "hello", via: "voice", threads: [A] },
    ]);
    expect(field().value).toBe("@natsume ");
  });

  it("offers only main in the @ list while main's Threads are attached", () => {
    mount();
    const options = () =>
      [...document.querySelectorAll(".yui-uc__opt-name")].map((o) => o.textContent);
    stream("perlica", { op: "threads", threads: [A] });

    type("@");
    expect(options()).toEqual(["Perlica"]);

    stream("perlica", { op: "threads", threads: [] });
    expect(options()).toEqual(["Perlica", "Natsume", "@everyone"]);
  });

  it("shows main's attached Threads as chips and sends them to main with a typed message, or alone", () => {
    mount();
    stream("perlica", { op: "threads", threads: [A, B] });

    expect(
      [...document.querySelectorAll(".yui-uc__dock .yui-input__thread")].map((c) => c.textContent),
    ).toEqual(["Thread · Quote reply", "Thread · Fix the flaky test"]);

    type("handle these");
    press("Enter");
    view.turnDone({ sendId: "send-1", preset: "perlica" });
    press("Enter");

    expect(routed).toEqual([
      { sendId: "send-1", to: "perlica", text: "handle these", threads: [A, B] },
      { sendId: "send-2", to: "perlica", text: "", threads: [A, B] },
    ]);
  });
});

describe("unified view — a face that changes", () => {
  const framed = {
    id: "natsume",
    name: "Natsume",
    thumbnail: "asset://n.png",
    crop: { x: 0.2, y: 0.05, size: 0.5 },
  };

  it("repaints the cast chip and an open @ list with the new crop", () => {
    mount();
    type("@");
    cast = [CAST[0]!, framed];

    view.refresh();

    for (const root of [".yui-uc__chip:nth-child(2)", "[role=option]:nth-child(2)"]) {
      const img = document.querySelector(`${root} .yui-uc__avatar > img`);
      expect(img?.getAttribute("src"), root).toBe("asset://n.png");
      expect((img as HTMLElement).style.getPropertyValue("--yui-crop-size"), root).toBe("0.5");
    }
  });
});

describe("unified view — running replies", () => {
  it("turns send into stop while a reply runs, and stop ends every turn and the sequence", () => {
    mount();
    pick(2);
    type("hi");
    press("Enter");
    const first = routed[0]!.to;
    stream(first, { op: "busy", busy: true });
    const form = document.querySelector(".yui-uc__dock .yui-input")!;
    expect(form.classList.contains("is-running")).toBe(true);

    document.querySelector<HTMLButtonElement>(".yui-uc__dock .yui-input__send")!.click();
    view.turnDone({ sendId: "send-1", preset: first });

    expect(stops).toBe(1);
    expect(routed).toHaveLength(1);
  });

  it("a speech onset acts as the stop button while a send runs, and does nothing while idle", () => {
    mount();
    view.speechOnset();
    expect(stops).toBe(0);

    pick(2);
    type("hi");
    press("Enter");

    view.speechOnset();

    expect(stops).toBe(1);
    expect(routed).toHaveLength(1);
    expect(
      document.querySelector(".yui-uc__dock .yui-input")!.classList.contains("is-running"),
    ).toBe(false);
  });

  it("another window's stop ends the sequence without sending a stop of its own", () => {
    mount();
    pick(2);
    type("hi");
    press("Enter");
    const first = routed[0]!.to;

    view.stop();
    view.turnDone({ sendId: "send-1", preset: first });

    expect(stops).toBe(0);
    expect(routed).toHaveLength(1);
    expect(
      document.querySelector(".yui-uc__dock .yui-input")!.classList.contains("is-running"),
    ).toBe(false);
  });

  it("puts a failed send's text back into an empty field", () => {
    mount();

    stream("natsume", { op: "restore-input", text: "hi there", images: [] });

    expect(field().value).toBe("hi there");
  });

  it("shows a routed turn's error under the composer", () => {
    mount();

    stream("natsume", { op: "input-error", message: "Could not reach the backend" });

    expect(document.querySelector(".yui-uc__dock .yui-input__error")?.textContent).toBe(
      "Could not reach the backend",
    );
  });

  it("keeps a failed routed turn's error while the send still waits for its turn to close", () => {
    mount();
    type("hi");
    press("Enter");

    stream("natsume", { op: "input-error", message: "Backend not configured" });
    stream("natsume", { op: "busy", busy: false });

    expect(document.querySelector(".yui-uc__dock .yui-input__error")?.textContent).toBe(
      "Backend not configured",
    );
  });

  it("offers an error's fix and sends its click back to the preset that failed", () => {
    mount();
    const clicked: string[] = [];
    view.onInputErrorAction((preset) => clicked.push(preset));

    stream("natsume", {
      op: "input-error",
      message: "Connect a backend first.",
      action: { label: "Open Connection" },
    });
    const fix = document.querySelector<HTMLButtonElement>(
      ".yui-uc__dock .yui-input__error-action",
    )!;
    expect(fix.textContent).toBe("Open Connection");
    fix.click();

    expect(clicked).toEqual(["natsume"]);
  });

  it("focuses the window and the field on a summon", async () => {
    mount();

    stream("perlica", { op: "summon-input" });

    await vi.waitFor(() => expect(document.activeElement).toBe(field()));
    expect(focusWindow).toHaveBeenCalledOnce();
  });

  it("shows one character's line at a time, the other waiting", () => {
    mount();

    stream("perlica", { op: "begin" });
    stream("perlica", { op: "push", text: "First." });
    stream("natsume", { op: "begin" });
    stream("natsume", { op: "push", text: "Second." });

    expect(boxText()).toBe("First.");
    expect(document.querySelector(".yui-plate__name")?.textContent).toBe("Perlica");
    expect(chipStates()).toEqual(["talk", "think"]);

    stream("perlica", { op: "end" });

    expect(boxText()).toBe("Second.");
    expect(document.querySelector(".yui-plate__name")?.textContent).toBe("Natsume");
    expect(chipStates()).toEqual(["idle", "talk"]);
  });

  it("drags the window from the box's name plate", () => {
    mount();
    stream("perlica", { op: "begin" });
    stream("perlica", { op: "push", text: "First." });

    document
      .querySelector(".yui-plate")!
      .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));

    expect(startDragging).toHaveBeenCalledOnce();
  });

  it.each([
    { preset: "natsume", text: "hi all", mention: "everyone", shown: ["You → everyone", "hi all"] },
    {
      preset: "natsume",
      text: "@everyone hi all",
      mention: "everyone",
      shown: ["You → everyone", "hi all"],
    },
    {
      preset: "natsume",
      text: "@Natsume are you up?",
      mention: "character",
      shown: ["You → Natsume", "are you up?"],
    },
    {
      preset: "natsume",
      text: "@Natsume @natsume hi",
      mention: "character",
      shown: ["You → Natsume", "hi"],
    },
    {
      preset: "perlica",
      text: "@Natsume what do you think?",
      mention: "character",
      shown: ["You → Perlica", "@Natsume what do you think?"],
    },
    {
      preset: "natsume",
      text: "@Natsume Two hi",
      mention: "character",
      shown: ["You → Natsume", "Two hi"],
    },
  ] as const)("leads a quote with who it went to, dropping only an @name that repeats it: $text", ({
    preset,
    text,
    mention,
    shown,
  }) => {
    cast = [...CAST, { id: "natsume-two", name: "Natsume Two" }];
    mount();

    stream(preset, { op: "quote", quote: { text, via: "text", images: 0, mention } });

    expect(
      [".yui-bubble__quote-who", ".yui-bubble__quote-text"].map(
        (sel) => document.querySelector(sel)?.textContent,
      ),
    ).toEqual(shown);
  });
});

describe("unified view — the trigger line", () => {
  it("draws why she spoke in the quote slot, without the delivery dot", () => {
    mount();

    stream("perlica", { op: "quote-trigger", text: "09:00 Morning greeting" });

    const quote = document.querySelector(".yui-bubble__quote")!;
    expect(quote.textContent).toBe("09:00 Morning greeting");
    expect(quote.querySelector(".yui-signal-line__dot")).toBeNull();
  });
});

describe("unified view — the backlog", () => {
  it("labels the user's lines with who they went to", () => {
    transcripts = {
      perlica: [
        { role: "user", text: "hi all", ts: T - 90_000, send_id: "s1", mention: "everyone" },
        { role: "assistant", text: "Hello.", ts: T - 80_000 },
        { role: "user", text: "@Natsume what do you think?", ts: T - 55_000, send_id: "s4" },
      ],
      natsume: [
        { role: "user", text: "hi all", ts: T - 89_000, send_id: "s1", mention: "everyone" },
        { role: "user", text: "just you", ts: T - 70_000, send_id: "s2" },
        { role: "user", text: "@natsume still there?", ts: T - 60_000, send_id: "s3" },
      ],
    };
    mount();
    stream("perlica", { op: "begin" });
    stream("perlica", { op: "push", text: "Now." });

    document.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!.click();

    expect(
      [...document.querySelectorAll(".yui-bubble__backlog-list li")].map((li) => [
        li.querySelector(".yui-bubble__backlog-who")?.textContent,
        li.querySelector(".yui-bubble__backlog-text")?.textContent,
      ]),
    ).toEqual([
      ["You → everyone", "hi all"],
      ["Perlica", "Hello."],
      ["You → Natsume", "just you"],
      ["You → Natsume", "still there?"],
      ["You → Perlica", "@Natsume what do you think?"],
    ]);
  });

  it("names the default character by its card name or Unnamed character in the backlog", () => {
    cast = [
      { id: "default", name: "default" },
      { id: "natsume", name: "Natsume" },
    ];
    transcripts = {
      default: [{ role: "assistant", text: "Hi there.", ts: T - 80_000 }],
      natsume: [],
    };
    mount();
    stream("default", { op: "begin" });
    stream("default", { op: "push", text: "Now." });

    document.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!.click();

    expect(
      document.querySelector(".yui-bubble__backlog-list .yui-bubble__backlog-who")?.textContent,
    ).toBe("Unnamed character");

    stream("default", { op: "name", name: "Yui" });
    document.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!.click();
    document.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!.click();

    expect(
      document.querySelector(".yui-bubble__backlog-list .yui-bubble__backlog-who")?.textContent,
    ).toBe("Yui");
  });

  it("routes a chip pick of the blank-card default by its display name", () => {
    cast = [
      { id: "default", name: "default" },
      { id: "natsume", name: "Natsume" },
    ];
    transcripts = { default: [], natsume: [] };
    mount();
    pick(0);

    expect(recipients()[0]).toEqual(["Unnamed character", "true"]);
    expect(field().placeholder).toBe("Say something to Unnamed character…");

    type("hi");
    press("Enter");

    expect(routed).toEqual([
      { sendId: "send-1", to: "default", text: "@Unnamed character hi", mention: "character" },
    ]);

    document.querySelector<HTMLButtonElement>(".yui-bubble__backlog-toggle")!.click();

    expect(
      [...document.querySelectorAll(".yui-bubble__backlog-list li")].map((li) => [
        li.querySelector(".yui-bubble__backlog-who")?.textContent,
        li.querySelector(".yui-bubble__backlog-text")?.textContent,
      ]),
    ).toEqual([["You → Unnamed character", "hi"]]);
  });

  it("routes a typed @name of the blank-card default by its display name", () => {
    cast = [
      { id: "default", name: "default" },
      { id: "natsume", name: "Natsume" },
    ];
    transcripts = {
      default: [],
      natsume: [{ role: "assistant", text: "Yes.", ts: T - 50_000, turn_id: "3" }],
    };
    mount();

    type("@Unnamed character hi");
    press("Enter");

    expect(routed).toEqual([
      { sendId: "send-1", to: "default", text: "@Unnamed character hi", mention: "character" },
    ]);
  });
});

describe("unified Backend commands", () => {
  const commands = [{ name: "status", description: "Session info", args: "" }];
  it.each(["chip", "mention"])("offers the picked character's commands through a %s", (via) => {
    mount();
    stream("perlica", { op: "commands", commands });
    if (via === "chip") pick(0);
    else {
      type("@per");
      press("Tab");
    }
    type("/");
    expect(document.querySelector(".yui-uc__dock .yui-cmd-list")?.hasAttribute("hidden")).toBe(
      false,
    );
    expect(document.querySelector(".yui-cmd-list__row")?.textContent).toBe("/statusSession info");
    expect(
      document.querySelector(".yui-uc__dock .yui-cmd-list__rows")?.getAttribute("aria-label"),
    ).toBe("Commands for Perlica");
    expect(
      document.getElementById(field().getAttribute("aria-controls")!)?.closest(".yui-uc__dock")
        ?.className,
    ).toBe("yui-uc__dock");
  });
  it.each([null, 2])("sends /status as text without one picked recipient (%s)", (recipient) => {
    mount();
    stream("perlica", { op: "commands", commands });
    if (recipient !== null) pick(recipient);
    type("/status");
    expect(document.querySelector(".yui-cmd-list:not([hidden])")).toBeNull();
    press("Enter");
    expect(routed[0]?.text).toBe(recipient === null ? "/status" : "@everyone /status");
  });
  it.each([
    false,
    true,
  ])("admits an idle picked character while another runs, refuses its raw busy (%s)", (busy) => {
    mount();
    const controls: unknown[] = [];
    view.onCommandControl((event) => controls.push(event));
    stream("perlica", { op: "commands", commands });
    stream("natsume", { op: "busy", busy: true });
    stream("perlica", { op: "busy", busy });
    pick(0);
    type("/status");
    press("Enter");
    expect(controls).toEqual(
      busy
        ? [{ preset: "perlica", op: { op: "composing", composing: true } }]
        : [
            { preset: "perlica", op: { op: "composing", composing: true } },
            { preset: "perlica", op: { op: "command", name: "status", args: "" } },
            { preset: "perlica", op: { op: "composing", composing: false } },
          ],
    );
    expect(field().value).toBe(busy ? "/status" : "");
    expect(routed).toEqual([]);
    if (busy)
      expect(document.querySelector(".yui-uc__dock .yui-input__error")?.textContent).toBe(
        "Perlica is replying. Try again when they finish.",
      );
  });
  it("keeps a typed leading @name command as text", () => {
    mount();
    stream("perlica", { op: "commands", commands });
    type("@Perlica /status");
    press("Enter");
    expect(routed[0]?.text).toBe("@Perlica /status");
  });
  it("shows replayed and interleaved replies with the latest speaker and closes that character's reply", () => {
    mount();
    const controls: unknown[] = [];
    view.onCommandControl((event) => controls.push(event));
    stream("perlica", { op: "command-reply", reply: { kind: "pending", name: "status" } });
    expect(document.querySelector(".yui-cmd-reply__head")?.textContent).toContain(
      "Perlica · /status",
    );
    stream("natsume", {
      op: "command-reply",
      reply: { kind: "settled", name: "status", text: "Ready" },
    });
    expect(document.querySelector(".yui-cmd-reply__head")?.textContent).toContain(
      "Natsume · /status",
    );
    const card = document.querySelector<HTMLElement>(".yui-cmd-reply")!;
    expect(card.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>(".yui-cmd-reply__close")!.click();
    expect(controls).toEqual([{ preset: "natsume", op: { op: "command-reply-close" } }]);
  });
});

it("keeps the reply visible without a speech line", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(resolve(__dirname, "unified-window.css"), "utf8");
  document.head.append(style);
  try {
    mount();
    stream("perlica", {
      op: "command-reply",
      reply: { kind: "settled", name: "status", text: "OK" },
    });
    const card = document.querySelector<HTMLElement>(".yui-cmd-reply")!;
    expect(card.hidden).toBe(false);
    for (let el: HTMLElement | null = card; el; el = el.parentElement)
      expect(getComputedStyle(el).display).not.toBe("none");
  } finally {
    style.remove();
  }
});

it.each([
  "settled",
  "clear",
] as const)("refuses a second pending command and admits it after %s", (kind) => {
  mount();
  const controls: unknown[] = [];
  view.onCommandControl((event) => controls.push(event));
  stream("perlica", {
    op: "commands",
    commands: [{ name: "status", description: "Info", args: "" }],
  });
  pick(0);
  stream("perlica", { op: "command-reply", reply: { kind: "pending", name: "status" } });
  type("/status");
  press("Enter");
  expect(controls).toEqual([{ preset: "perlica", op: { op: "composing", composing: true } }]);
  expect(field().value).toBe("/status");
  expect(document.querySelector(".yui-uc__dock .yui-input__error")?.textContent).toBe(
    "Perlica is still running /status.",
  );
  stream("perlica", {
    op: "command-reply",
    reply: kind === "clear" ? { kind } : { kind, name: "status", text: "OK" },
  });
  press("Enter");
  expect(controls).toEqual([
    { preset: "perlica", op: { op: "composing", composing: true } },
    { preset: "perlica", op: { op: "command", name: "status", args: "" } },
    { preset: "perlica", op: { op: "composing", composing: false } },
  ]);
  expect(field().value).toBe("");
  expect(document.querySelector(".yui-uc__dock .yui-input__error")?.textContent).toBe("");
});

describe("unified view — Skill commands", () => {
  const A = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };

  it("routes a picked skill to the checked recipient with the typed args and the attached Threads", () => {
    mount();
    view.setSkills([
      {
        name: "herdr:herdr",
        description: "Run coding agents",
        hint: "",
        call: { name: "herdr", pluginId: "herdr" },
      },
    ]);
    stream("perlica", { op: "threads", threads: [A] });
    pick(0);

    type("/herdr:herdr watch the build");
    press("Enter");

    expect(routed).toEqual([
      {
        sendId: "send-1",
        to: "perlica",
        text: "@Perlica watch the build",
        mention: "character",
        threads: [A],
        skill: { name: "herdr", pluginId: "herdr", args: "watch the build" },
      },
    ]);
  });
});

describe("unified view — composing attention", () => {
  it("sends composing to the shown recipient, moves it on a pick, and reaches the cast for everyone", () => {
    mount();
    const controls: unknown[] = [];
    view.onCommandControl((event) => controls.push(event));

    type("hi");
    expect(controls).toEqual([{ preset: "natsume", op: { op: "composing", composing: true } }]);

    controls.length = 0;
    pick(0);
    expect(controls).toEqual([
      { preset: "natsume", op: { op: "composing", composing: false } },
      { preset: "perlica", op: { op: "composing", composing: true } },
    ]);

    controls.length = 0;
    pick(2);
    expect(controls).toEqual([{ preset: "natsume", op: { op: "composing", composing: true } }]);
  });

  it("clears every target when the window disposes", () => {
    mount();
    const controls: unknown[] = [];
    view.onCommandControl((event) => controls.push(event));
    type("hi");
    controls.length = 0;

    view.dispose();
    view = undefined as never;

    expect(controls).toEqual([{ preset: "natsume", op: { op: "composing", composing: false } }]);
  });
});
