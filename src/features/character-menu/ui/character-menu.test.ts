// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("./character-menu.css", () => ({}));

import type { MenuState } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createCharacterMenu, MENU_PILLS } from "./character-menu";

let mount: HTMLElement;
const menus: ReturnType<typeof createCharacterMenu>[] = [];

beforeEach(() => {
  setLocale("en");
  document.body.innerHTML = "";
  mount = document.createElement("div");
  document.body.appendChild(mount);
});
afterEach(() => {
  for (const menu of menus.splice(0)) menu.dispose();
  vi.useRealTimers();
});

type Resistible = "step_aside" | "turn-off" | "rest" | "reset";
type TestState = MenuState & { resistibleActions?: readonly Resistible[] };

/** Each column's place for the side both stand on. */
const COLUMNS = {
  none: { right: { left: 288, width: 0 }, left: { left: 8, width: 0 } },
  right: { right: { left: 288, width: 0 }, left: { left: 440, width: 0 } },
  left: { right: { left: 8, width: 0 }, left: { left: -160, width: 0 } },
};

function build(over: Partial<TestState> = {}, opts: { fold?: "none" | "left" | "right" } = {}) {
  const state: TestState = {
    talk: false,
    things: "ready",
    rest: null,
    clickThrough: false,
    listen: false,
    unified: false,
    bodies: [
      { id: "yui", label: "Yui" },
      { id: "natsume", label: "Natsume" },
    ],
    body: "yui",
    voices: [],
    voice: "",
    pace: "normal",
    waiting: 0,
    lettersUnread: 0,
    attitude: null,
    ...over,
  };
  const order: string[] = [];
  let blur = (): void => {};
  const actions = {
    talk: vi.fn(),
    things: vi.fn(() => void order.push("things")),
    rest: vi.fn(),
    stepAside: vi.fn(() => void order.push("stepAside")),
    clickThrough: vi.fn(),
    listen: vi.fn(),
    settings: vi.fn(() => void order.push("settings")),
    body: vi.fn(),
    voice: vi.fn(),
    pace: vi.fn(),
    threads: vi.fn(),
    letters: vi.fn(() => void order.push("letters")),
    unified: vi.fn(),
    reset: vi.fn(),
    turnOff: vi.fn(),
    quit: vi.fn(() => void order.push("quit")),
    take: vi.fn(),
    putBack: vi.fn(),
    hover: vi.fn(),
    resisted: vi.fn(),
  };
  const restore = vi.fn(async () => void order.push("restore"));
  let kind: "main" | "bound" = "main";
  let now = 1_000_000;
  let reduced = false;
  const deps = {
    mount,
    kind: () => kind,
    name: () => "Yui",
    read: () => state,
    place: vi.fn(async () => ({
      fold: opts.fold ?? ("none" as const),
      columns: COLUMNS[opts.fold ?? "none"],
      top: 200,
      crowded: false,
      chest: { x: 200, y: 260 },
      head: 90,
    })),
    restore,
    actions,
    onBlur: (cb: () => void) => {
      blur = cb;
      return () => {};
    },
    now: () => now,
    reducedMotion: () => reduced,
  };
  const menu = createCharacterMenu(deps);
  menus.push(menu);
  const setKind = (next: "main" | "bound") => {
    kind = next;
  };
  const setReduced = (next: boolean) => {
    reduced = next;
  };
  const advance = (ms: number) => {
    now += ms;
  };
  return { menu, actions, restore, order, state, blur: () => blur(), setKind, setReduced, advance };
}

const TOP = { right: ["Talk", "Things to do", "Listen"], left: ["Rest", "Step aside", "More"] };
const MORE = {
  right: ["Threads", "Letters", "Unified chat", "Terminal", "Reset chat", "Quit"],
  left: ["Back", "Body", "Voice", "Pace", "Click-through", "Settings"],
};
const shown = () => ({ right: labels("right"), left: labels("left") });
const labels = (side: "left" | "right") =>
  [...mount.querySelectorAll(`.yui-cmenu__col--${side} .yui-cmenu__label`)].map(
    (e) => e.textContent,
  );
const pill = (id: string) => mount.querySelector<HTMLButtonElement>(`[data-id="${id}"]`);
/** The small second line under a pill's label; null when it has none. */
const value = (id: string) => pill(id)?.querySelector(".yui-cmenu__value")?.textContent ?? null;
const click = (id: string) => pill(id)?.click();
const focused = () => document.activeElement?.closest("[data-id]")?.getAttribute("data-id") ?? null;
const press = (key: string) =>
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
const menuRoot = () => mount.querySelector<HTMLElement>(".yui-cmenu")!;
const outside = () =>
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
const leaving = () => [...mount.querySelectorAll<HTMLElement>(".yui-cmenu__col.is-leaving")];
// A mouse click, which carries a click count; Enter and Space click a button with none.
const tap = (id: string) =>
  mount
    .querySelector(`.yui-cmenu__col:not(.is-leaving) [data-id="${id}"]`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
const opacityEnded = (el: Element) =>
  el.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName: "opacity" }));

it("opens with focus on Talk and her name above her", async () => {
  const { menu } = build();

  await menu.open();

  expect(menu.isOpen()).toBe(true);
  expect(focused()).toBe("talk");
  expect(shown()).toEqual(TOP);
  expect(mount.querySelector(".yui-cmenu__name")?.textContent).toBe("Yui");
});

it.each([
  ["low", "pace0"],
  ["normal", "pace1"],
  ["high", "pace2"],
] as const)("draws the Pace pill at 24px with the %s pace's bars", async (pace, icon) => {
  const { menu } = build({ pace });
  await menu.open();
  click("more");

  const drawn = mount
    .querySelector('.yui-cmenu__col--left [data-id="pace"] [data-icon]')
    ?.getAttribute("data-icon");
  const size = mount
    .querySelector('.yui-cmenu__col--left [data-id="pace"] [data-icon]')
    ?.getAttribute("width");
  expect([drawn, size]).toEqual([icon, "24"]);
});

it("draws the None voice choice with voice-off", async () => {
  const { menu } = build({ voices: [{ id: "", label: "" }], voice: "" });
  await menu.open();

  click("more");
  tap("voice");
  const none = mount.querySelector(
    '.yui-cmenu__col--left:not(.is-leaving) [data-id="voice:"] [data-icon]',
  );
  expect(none?.getAttribute("data-icon")).toBe("voice-off");
});

it.each([
  ["warm", "warm", "Yui: warm to you"],
  ["none", "Not rated yet", "Yui: Not rated yet"],
] as const)("shows her attitude toward the user as %s under her name", async (attitude, word, label) => {
  const { menu } = build({ attitude });

  await menu.open();

  const line = mount.querySelector<HTMLElement>(".yui-cmenu__attitude");
  expect(line?.querySelector<HTMLElement>(".yui-hearts")?.dataset.attitude).toBe(attitude);
  expect(line?.textContent).toBe(word);
  expect(line?.getAttribute("role")).toBe("note");
  expect(line?.getAttribute("aria-label")).toBe(label);
});

it("updates the drawn hearts and word in place, and drops the line while Relations are off", async () => {
  Element.prototype.animate = vi.fn(() => ({
    finished: Promise.resolve(),
    cancel: () => {},
  })) as never;
  const { menu, state } = build({ attitude: "warm" });
  await menu.open();
  const line = () => mount.querySelector<HTMLElement>(".yui-cmenu__attitude");
  const first = line();

  state.attitude = "close";
  menu.refresh();

  expect(line()).toBe(first);
  expect(line()?.querySelector<HTMLElement>(".yui-hearts")?.dataset.attitude).toBe("close");
  expect(line()?.textContent).toBe("close");

  state.attitude = null;
  menu.refresh();

  expect(line()).toBeNull();
});

it("draws the line without a morph when the menu reopens at another attitude", async () => {
  const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: () => {} }));
  Element.prototype.animate = animate as never;
  const { menu, state } = build({ attitude: "neutral" });
  await menu.open();
  await menu.close();

  state.attitude = "close";
  await menu.open();

  expect(animate).not.toHaveBeenCalled();
  const line = mount.querySelector<HTMLElement>(".yui-cmenu__attitude");
  expect(line?.querySelector<HTMLElement>(".yui-hearts")?.dataset.attitude).toBe("close");
  expect(line?.textContent).toBe("close");
});

it("keeps her name plate in place when the menu redraws", async () => {
  const { menu, state } = build({ attitude: "warm" });
  await menu.open();
  const root = menuRoot();
  const plate = root.querySelector(".yui-cmenu__plate")!;
  const added: Node[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) added.push(...record.addedNodes);
  });
  observer.observe(root, { childList: true });

  state.listen = true;
  menu.refresh();
  await new Promise((resolve) => setTimeout(resolve, 0));

  observer.disconnect();
  expect(added).not.toContain(plate);
});

it("reads her kind on each open, so one menu serves every character", async () => {
  const { menu, setKind } = build();
  await menu.open();
  const main = labels("right");
  press("Escape");
  await menu.close();
  setKind("bound");

  await menu.open();

  expect([main, labels("right")]).toEqual([
    ["Talk", "Things to do", "Listen"],
    ["Talk", "Things to do"],
  ]);
});

it("redraws from the state it reads on refresh, focus staying on its row", async () => {
  const { menu, state } = build();
  await menu.open();
  pill("listen")?.focus();
  state.listen = true;

  menu.refresh();

  expect([pill("listen")?.getAttribute("aria-checked"), focused()]).toEqual(["true", "listen"]);
});

it("fills both columns with More, and Back returns to More's pill at the top", async () => {
  const { menu } = build();
  await menu.open();

  click("more");
  expect(shown()).toEqual(MORE);
  expect(focused()).toBe("body");

  click("back");
  expect(shown()).toEqual(TOP);
  expect(focused()).toBe("more");
});

it.each([
  ["main", { waiting: 2, unified: true }, "2 waiting", "On", ["reset", "quit"]],
  ["bound", { waiting: 2 }, null, null, ["reset", "turn-off"]],
] as const)("ends the %s window's More with its danger picks, the waiting Threads under Threads in main alone", async (kind, over, waiting, unified, danger) => {
  const { menu, setKind } = build(over);
  setKind(kind);
  await menu.open();
  click("more");

  expect(value("threads")).toBe(waiting);
  expect(value("unified")).toBe(unified);
  expect(
    [...mount.querySelectorAll<HTMLElement>(".yui-cmenu__col--right .is-danger")].map(
      (e) => e.dataset.id,
    ),
  ).toEqual(danger);
  expect(rows("right")[4]).toBe("separator");
});

it.each([
  [0, null, null],
  [2, "New letter", "2 new"],
] as const)("More and Letters show their value and dot only while a letter is unread (%i)", async (lettersUnread, moreValue, lettersValue) => {
  const { menu, state } = build({ lettersUnread });
  await menu.open();
  const shape = (id: string) => {
    const button = pill(id);
    const dot = button?.querySelector(".yui-cmenu__dot");
    return [
      button !== null && button !== undefined,
      value(id),
      dot !== null && dot !== undefined,
      dot?.getAttribute("aria-hidden") ?? null,
      dot?.previousElementSibling?.classList.contains("yui-cmenu__text") ?? false,
    ];
  };
  const expected = (word: string | null) => [
    true,
    word,
    word !== null,
    word === null ? null : "true",
    word !== null,
  ];
  const more = shape("more");
  const moreDot = pill("more")?.querySelector(".yui-cmenu__dot");
  click("more");
  const letters = shape("letters");
  const glyph = pill("letters")?.querySelector("[data-icon]")?.getAttribute("data-icon");
  expect([more, letters]).toEqual([expected(moreValue), expected(lettersValue)]);
  if (lettersUnread > 0) {
    expect(moreDot?.nextElementSibling?.classList.contains("yui-cmenu__chev")).toBe(true);
    expect(glyph).toBe("letter");
    click("back");
    state.lettersUnread = 0;
    menu.refresh();
    expect([
      shape("more"),
      value("more"),
      pill("more")?.querySelector(".yui-cmenu__dot") ?? null,
    ]).toEqual([expected(null), null, null]);
    click("more");
    expect([value("letters"), pill("letters")?.querySelector(".yui-cmenu__dot") ?? null]).toEqual([
      null,
      null,
    ]);
  }
});

it.each([
  ["body", ["Back", "Yui", "Natsume", "More…"], "body:yui"],
  ["voice", ["Back", "None", "More…"], "voice:"],
  ["pace", ["Back", "Less", "Normal", "More"], "pace:normal"],
] as const)("opens %s over More's left column alone, and Back, Escape and a pick return to More", async (list, items, chosen) => {
  const { menu } = build({ voices: [{ id: "", label: "" }] });
  await menu.open();
  click("more");

  click(list);
  expect([shown(), focused()]).toEqual([{ right: MORE.right, left: items }, chosen]);

  for (const leave of [
    () => click("back"),
    () => press("Escape"),
    () => press("ArrowLeft"),
    () => click(chosen),
  ]) {
    leave();
    expect([shown(), focused()]).toEqual([MORE, list]);
    click(list);
  }
});

it("moves between More's columns with ← and →, ← from the left one going back", async () => {
  const { menu } = build();
  await menu.open();
  click("more");

  press("ArrowRight");
  const right = focused();
  press("ArrowLeft");
  const left = focused();
  press("ArrowLeft");

  expect([right, left, focused()]).toEqual(["letters", "body", "more"]);
});

const LONG = "A calm voice, low and slow, recorded at dawn";

it("shows the chosen body, voice and pace under their names, a pick changing the value once the pet reports it", async () => {
  const { menu, state } = build({
    voices: [
      { id: "v1", label: "Soft" },
      { id: "v2", label: LONG },
    ],
    voice: "v1",
  });
  await menu.open();
  click("more");
  const values = () => ["body", "voice", "pace"].map(value);
  const before = values();

  click("voice");
  click("voice:v2");
  const picked = values();
  state.voice = "v2";
  menu.refresh();

  expect([before, picked, values()]).toEqual([
    ["Yui", "Soft", "Normal"],
    ["Yui", "Soft", "Normal"],
    ["Yui", LONG, "Normal"],
  ]);
  expect(pill("voice")?.title).toBe(LONG);
  click("voice");
  expect(pill("voice:v2")?.title).toBe(LONG);
});

it("names and checks a voice chosen elsewhere from past the five its list opened with", async () => {
  const voices = Array.from({ length: 9 }, (_, i) => ({ id: `v${i + 1}`, label: `V${i + 1}` }));
  const { menu, state } = build({ voices, voice: "v1" });
  await menu.open();
  click("more");
  click("voice");

  state.voice = "v8";
  menu.refresh();
  const checked = pill("voice:v8")?.getAttribute("aria-checked");
  click("back");

  expect([checked, value("voice")]).toEqual(["true", "V8"]);
});

it("keeps the five bodies it opened with until it closes, a pick only moving the check", async () => {
  const bodies = Array.from({ length: 30 }, (_, i) => ({ id: `o${i + 1}`, label: `O${i + 1}` }));
  const { menu, actions, state } = build({ bodies, body: "o30" });
  actions.body.mockImplementation((id: string) => {
    state.body = id;
  });
  await menu.open();
  click("more");

  click("body");
  click("body:o2");
  click("body");

  expect(labels("left")).toEqual(["Back", "O1", "O2", "O3", "O4", "O30", "More…"]);
  expect(pill("body:o2")?.getAttribute("aria-checked")).toBe("true");
});

it("asks before Reset chat with focus on Cancel, and a confirmed reset keeps More open", async () => {
  const { menu, actions } = build();
  await menu.open();
  click("more");

  click("reset");
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(mount.querySelector(".yui-cmenu__sure")?.textContent).toBe("Sure?");

  mount.querySelector<HTMLButtonElement>(".yui-cmenu__sure")?.click();
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(menu.isOpen()).toBe(true);
  expect(labels("left")[0]).toBe("Back");
  expect(focused()).toBe("reset");
});

it("takes Esc as cancel the confirm, then Back, then close", async () => {
  const { menu, restore } = build();
  await menu.open();
  click("more");
  click("reset");

  press("Escape");
  expect(focused()).toBe("reset");
  expect(mount.querySelector(".yui-cmenu__sure")).toBeNull();
  press("Escape");
  expect(focused()).toBe("more");
  press("Escape");
  await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce());
  expect(menu.isOpen()).toBe(false);
  expect(mount.querySelector(".yui-cmenu__pill")).toBeNull();
});

it.each([
  [
    "a pointerdown outside it",
    () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })),
  ],
  ["focus leaving the window", (blur: () => void) => blur()],
])("leaves on %s, shown until its exit ends, then restores the window once", async (_name, leave) => {
  const { menu, restore, blur } = build();
  await menu.open();
  vi.useFakeTimers();

  leave(blur);

  expect(menuRoot().hidden).toBe(false);
  expect(restore).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(menuRoot().hidden).toBe(true);
  expect(mount.querySelector(".yui-cmenu__pill")).toBeNull();
  expect(restore).toHaveBeenCalledOnce();
  expect(menu.isOpen()).toBe(false);
});

it.each([
  ["Esc", () => press("Escape")],
  ["a closing pick", () => click("things")],
])("closes at once on %s and restores the window at once", async (_name, act) => {
  const { menu, restore } = build();
  await menu.open();

  act();

  expect(menuRoot().hidden).toBe(true);
  expect(restore).toHaveBeenCalledOnce();
});

it("takes the menu back when it is opened again during its exit", async () => {
  const { menu, restore } = build();
  await menu.open();
  vi.useFakeTimers();
  outside();
  const columns = [...mount.querySelectorAll(".yui-cmenu__col")];

  await menu.open();

  expect(menuRoot().hidden).toBe(false);
  expect(menuRoot().classList.contains("is-closing")).toBe(false);
  expect(mount.querySelectorAll(".is-out")).toHaveLength(0);
  // The cancelled exit's transitions end late, and its fallback timer passes.
  for (const column of columns) opacityEnded(column);
  await vi.advanceTimersByTimeAsync(1000);
  expect(menu.isOpen()).toBe(true);
  expect(restore).not.toHaveBeenCalled();
});

it("closes at once and restores once when an agent move ends it during its exit", async () => {
  const { menu, restore } = build();
  await menu.open();
  vi.useFakeTimers();
  outside();
  expect(menuRoot().hidden).toBe(false);

  void menu.close();

  expect(menuRoot().hidden).toBe(true);
  expect(restore).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(restore).toHaveBeenCalledOnce();
});

it("keeps the old columns inert and out of reach while a list swap crossfades, until their exit ends", async () => {
  const { menu } = build();
  await menu.open();

  tap("more");

  const old = leaving();
  const idsIn = (column: HTMLElement) =>
    [...column.querySelectorAll<HTMLElement>("[data-id]")].map((e) => e.dataset.id);
  expect(old.map((column) => [column.hasAttribute("inert"), idsIn(column)])).toEqual([
    [true, ["talk", "things", "listen"]],
    [true, ["rest", "step_aside", "more"]],
  ]);
  const targets = [...mount.querySelectorAll(MENU_PILLS)];
  expect(targets.filter((el) => old.some((column) => column.contains(el)))).toEqual([]);
  expect(focused()).toBe("body");

  // A second swap within the exit drops the first old columns at once.
  tap("back");
  expect(leaving().map((c) => c.dataset.list)).toEqual([undefined, "more"]);
  expect(focused()).toBe("more");

  opacityEnded(leaving()[0]!);
  expect(leaving()).toHaveLength(2);
  opacityEnded(leaving()[1]!);
  expect(leaving()).toEqual([]);
});

it("acts on the incoming column when Enter picks during a swap, with no crossfade", async () => {
  const { menu, actions } = build();
  await menu.open();
  click("more");
  tap("body");
  // Her body's list swaps the left column alone.
  expect(leaving().map((c) => c.dataset.list)).toEqual(["more"]);
  expect(focused()).toBe("body:yui");

  // Enter on the focused pill clicks it.
  (document.activeElement as HTMLElement).click();

  expect(actions.body).toHaveBeenCalledExactlyOnceWith("yui");
  expect(leaving()).toEqual([]);
  expect(shown()).toEqual(MORE);
  expect(focused()).toBe("body");
});

it("writes On under an ON toggle's name, and its pick keeps the menu open", async () => {
  const { menu, actions } = build({ listen: true });
  await menu.open();

  expect(pill("listen")?.getAttribute("aria-checked")).toBe("true");
  expect([value("listen"), value("rest")]).toEqual(["On", null]);

  click("listen");
  expect(actions.listen).toHaveBeenCalledExactlyOnceWith(false);
  expect(menu.isOpen()).toBe(true);
  expect(focused()).toBe("listen");
});

it("dims Things to do while a turn runs: a pick does nothing, the keyboard still reaches it, and it comes back as the turn ends", async () => {
  const { menu, actions, state } = build({ things: "busy" });
  await menu.open();
  const disabled = () => pill("things")?.getAttribute("aria-disabled");

  const running = disabled();
  press("ArrowDown");
  const reached = focused();
  click("things");
  const stayed = menu.isOpen();
  state.things = "ready";
  menu.refresh();

  expect([running, reached, stayed, disabled()]).toEqual(["true", "things", true, null]);
  expect(actions.things).not.toHaveBeenCalled();
});

it("leaves Things to do out while the Unified chat window shows, its focus going to Talk", async () => {
  const { menu, state } = build();
  await menu.open();
  press("ArrowDown");

  state.things = null;
  menu.refresh();

  expect([labels("right"), focused()]).toEqual([["Talk", "Listen"], "talk"]);
});

it.each([
  ["the top level", "things", ["things"]],
  ["More", "settings", ["more", "settings"]],
  ["More", "letters", ["more", "letters"]],
] as const)("runs a closing pick of %s once the window is restored: %s", async (_level, id, path) => {
  const { menu, order } = build();
  await menu.open();

  for (const step of path) click(step);
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(order).toEqual(["restore", id]);
  expect(menu.isOpen()).toBe(false);
});

it("runs a closing pick even when the window fails to restore", async () => {
  const { menu, actions, restore } = build();
  restore.mockImplementation(async () => {
    throw new Error("frame call failed");
  });
  await menu.open();

  click("things");

  await vi.waitFor(() => expect(actions.things).toHaveBeenCalledOnce());
  expect(menu.isOpen()).toBe(false);
});

it("names the inline confirm by the pick it confirms", async () => {
  const { menu } = build();
  await menu.open();
  click("more");

  click("reset");

  const sure = mount.querySelector(".yui-cmenu__sure");
  expect(mount.querySelector(".yui-cmenu__confirm")?.getAttribute("aria-label")).toBe(
    "Reset chat?",
  );
  expect(sure?.getAttribute("aria-label")).toBe("Sure? Reset chat");
  expect(sure?.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("reset");
});

const clock = (h: number, m: number, day = 27) => new Date(2026, 10, day, h, m).getTime();
const RESTING = {
  kind: "rest",
  choice: "morning",
  startedAt: clock(21, 10, 26),
  endsAt: clock(8, 0),
} as const;
const rows = (side: "left" | "right") =>
  [...mount.querySelectorAll(`.yui-cmenu__col--${side}:not(.is-leaving) > *`)].map(
    (e) => e.getAttribute("role") ?? "",
  );

it("opens Rest in the left column with a divider before Focus, the right column staying", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu } = build();
  await menu.open();

  click("rest");

  expect(labels("left")).toEqual([
    "Back",
    "For 1 hour",
    "Until tonight",
    "Until tomorrow morning",
    "Until I turn it off",
    "Focus 25 min",
    "Focus 50 min",
  ]);
  expect(rows("left")[5]).toBe("separator");
  expect(labels("right")).toEqual(TOP.right);
  expect(focused()).toBe("rest:hour");
});

it("draws Rest in the On look with its end under it while she rests", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu } = build({ rest: RESTING });
  await menu.open();

  expect([pill("rest")?.classList.contains("is-on"), labels("left")[0], value("rest")]).toEqual([
    true,
    "Rest",
    "Until 08:00",
  ]);
});

it("moves the keyboard past the status row and the divider", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu } = build({ rest: RESTING });
  await menu.open();
  click("rest");
  const first = focused();

  press("ArrowUp");
  const up = focused();
  press("ArrowDown");
  const down = focused();
  pill("rest:until_off")?.focus();
  press("ArrowDown");

  expect([first, up, down, focused()]).toEqual(["rest:end", "back", "rest:end", "rest:focus_25"]);
  expect(mount.querySelector(".yui-cmenu__status")?.textContent).toBe("Resting until 08:00");
});

it("starts or ends Rest on a pick and returns to the top level on Rest", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu, actions, state } = build({ rest: RESTING });
  await menu.open();

  click("rest");
  click("rest:end");
  const after = [shown(), focused()];
  state.rest = null;
  click("rest");
  click("rest:hour");

  expect(actions.rest.mock.calls).toEqual([["end"], ["hour"]]);
  expect(after).toEqual([TOP, "rest"]);
});

it("starts a Focus at once when a Focus length is picked, and closes the menu", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu, actions, restore } = build();
  await menu.open();
  click("rest");

  click("rest:focus_50");

  expect(menu.isOpen()).toBe(false);
  await vi.waitFor(() => expect(actions.rest).toHaveBeenCalledExactlyOnceWith("focus_50"));
  expect(restore).toHaveBeenCalledOnce();
});

it("moves focus to End now when its row leaves on refresh, else to Back", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(21, 10, 26));
  const { menu, state } = build({ rest: RESTING });
  await menu.open();
  click("rest");
  pill("rest:tonight")?.focus();

  state.rest = { ...RESTING, choice: "tonight", endsAt: clock(0, 0) };
  menu.refresh();
  const toEnd = focused();
  state.rest = null;
  menu.refresh();

  expect([toEnd, focused()]).toEqual(["rest:end", "back"]);
});

it("redraws an open Rest list at 08:00 without a click, offering Until tonight again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock(7, 59));
  const { menu } = build();
  await menu.open();
  click("rest");
  const before = labels("left").includes("Until tonight");

  vi.setSystemTime(clock(8, 0));
  menu.refresh();

  expect([before, labels("left").includes("Until tonight")]).toEqual([false, true]);
});

it("closes with refocus false and then calls stepAside when Step aside is picked", async () => {
  const { menu, actions, restore, order } = build();
  await menu.open();

  click("step_aside");

  await vi.waitFor(() => expect(order).toEqual(["restore", "stepAside"]));
  expect(restore).toHaveBeenCalledExactlyOnceWith({ refocus: false });
  expect(actions.stepAside).toHaveBeenCalledOnce();
  expect(menu.isOpen()).toBe(false);
});

it("sets clickThrough and closes the menu when Click-through is picked", async () => {
  const { menu, actions, restore } = build({ clickThrough: false });
  await menu.open();
  click("more");

  click("click_through");

  expect(actions.clickThrough).toHaveBeenCalledExactlyOnceWith(true);
  expect(menuRoot().hidden).toBe(true);
  await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce());
  expect(menu.isOpen()).toBe(false);
});

const statusRegion = () => mount.querySelector(".yui-cmenu__sr-status");
const sure = () => mount.querySelector(".yui-cmenu__sure");

it("opens Sure?/Cancel on a pointer pick on Quit without resisting, and quits on Sure?", async () => {
  const { menu, actions, order, state } = build();
  await menu.open();
  click("more");

  tap("quit");
  expect(actions.resisted).not.toHaveBeenCalled();
  expect(actions.take).toHaveBeenCalledExactlyOnceWith("right");
  expect(sure()).toBeNull();
  state.hold = { phase: "in_place" };
  menu.refresh();
  expect(sure()?.textContent).toBe("Sure?");
  expect([menu.isOpen(), actions.quit.mock.calls.length]).toEqual([true, 0]);

  mount.querySelector<HTMLButtonElement>(".yui-cmenu__sure")?.click();
  await vi.waitFor(() => expect(order).toEqual(["restore", "quit"]));
  expect(actions.quit).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
});

it("opens Sure?/Cancel on a keyboard pick on Quit without resisting, with focus on Cancel", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  pill("quit")?.focus();

  // Programmatic activation has no click count, like Enter and Space.
  click("quit");
  expect(actions.resisted).not.toHaveBeenCalled();
  expect(actions.take).toHaveBeenCalledExactlyOnceWith("right");
  expect(sure()).toBeNull();
  state.hold = { phase: "in_place" };
  menu.refresh();

  expect(focused()).toBe("quit");
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(statusRegion()?.textContent).toBe("");
  expect(sure()?.textContent).toBe("Sure?");
  expect(actions.quit).not.toHaveBeenCalled();
});

it("resists a pointer pick on Reset chat once, springs the pill, and executes on the second click after the guard", async () => {
  const { menu, actions, advance } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");

  tap("reset");
  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("reset");
  expect(pill("reset")?.classList.contains("is-resisted")).toBe(true);
  expect([menu.isOpen(), actions.reset.mock.calls.length]).toEqual([true, 0]);
  expect(sure()).toBeNull();

  // A second click inside the 320 ms spring is ignored.
  tap("reset");
  expect(actions.reset).not.toHaveBeenCalled();

  advance(320);
  tap("reset");
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
});

it("resists a keyboard pick on Reset chat without moving the pill, pins focus and announces through the live status region", async () => {
  const { menu, actions, advance } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");
  pill("reset")?.focus();

  // Programmatic activation has no click count, like Enter and Space.
  click("reset");

  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("reset");
  expect(pill("reset")?.classList.contains("is-resisted")).toBe(false);
  expect(focused()).toBe("reset");
  const region = statusRegion();
  expect(region?.getAttribute("role")).toBe("status");
  expect(region?.textContent).toBe(
    "Yui playfully pushed back on Reset chat. Activate again to continue.",
  );
  expect(menuRoot().contains(region)).toBe(false);
  expect(actions.reset).not.toHaveBeenCalled();

  advance(320);
  click("reset");
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
});

it.each([
  ["reduced motion is on", true, ["reset"] as readonly Resistible[], "reset"],
])("opens Sure?/Cancel with focus on Cancel when %s", async (_name, reducedMotion, resistibleActions, action) => {
  const { menu, actions, setReduced } = build({ resistibleActions });
  setReduced(reducedMotion);
  await menu.open();
  click("more");

  tap(action);

  expect(actions.resisted).not.toHaveBeenCalled();
  expect(document.activeElement?.textContent).toBe("Cancel");
  expect(sure()?.textContent).toBe("Sure?");
  mount.querySelector<HTMLButtonElement>(".yui-cmenu__sure")?.click();
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
});

it("bypasses Sure? for a resisted Reset chat on the second click and keeps More open", async () => {
  const { menu, actions, advance } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");

  tap("reset");
  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("reset");
  expect(sure()).toBeNull();
  advance(320);
  tap("reset");

  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
  expect(menu.isOpen()).toBe(true);
  expect(focused()).toBe("reset");
});

it("bypasses Sure? for a resisted Turn off on the second click and closes the window", async () => {
  const { menu, actions, advance, setKind } = build({ resistibleActions: ["turn-off"] });
  setKind("bound");
  await menu.open();
  click("more");

  tap("turn-off");
  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("turn-off");
  expect(sure()).toBeNull();
  advance(320);
  tap("turn-off");

  await vi.waitFor(() => expect(actions.turnOff).toHaveBeenCalledOnce());
  expect(sure()).toBeNull();
  expect(menu.isOpen()).toBe(false);
});

it("runs a resisted Step aside directly on the second click", async () => {
  const { menu, actions, restore, order, advance } = build({ resistibleActions: ["step_aside"] });
  await menu.open();

  tap("step_aside");
  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("step_aside");
  expect(actions.stepAside).not.toHaveBeenCalled();
  advance(320);
  tap("step_aside");

  await vi.waitFor(() => expect(order).toEqual(["restore", "stepAside"]));
  expect(restore).toHaveBeenCalledExactlyOnceWith({ refocus: false });
  expect(menu.isOpen()).toBe(false);
});

it("opens Rest's list on the second resisted click", async () => {
  const { menu, actions, advance } = build({ resistibleActions: ["rest"] });
  await menu.open();

  tap("rest");
  expect(actions.resisted).toHaveBeenCalledExactlyOnceWith("rest");
  expect(pill("back")).toBeNull();
  advance(320);
  tap("rest");

  expect(pill("back")).not.toBeNull();
  expect(actions.resisted).toHaveBeenCalledOnce();
  expect(menu.isOpen()).toBe(true);
});

it("resists once on each open", async () => {
  const { menu, actions } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");
  tap("reset");
  expect(actions.resisted).toHaveBeenCalledTimes(1);

  await menu.close();
  await menu.open();
  click("more");
  tap("reset");

  expect(actions.resisted).toHaveBeenCalledTimes(2);
});

it("morphs Reset chat into Sure?/Cancel on a third click after the direct second click", async () => {
  const { menu, actions, advance } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");

  tap("reset");
  advance(320);
  tap("reset");
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();

  advance(320);
  tap("reset");
  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()?.textContent).toBe("Sure?");
  expect(document.activeElement?.textContent).toBe("Cancel");

  mount.querySelector<HTMLButtonElement>(".yui-cmenu__sure")?.click();
  expect(actions.reset).toHaveBeenCalledTimes(2);
});

it("clears an open Quit confirm when a resisted Reset chat executes directly", async () => {
  const { menu, actions, advance, state } = build({ resistibleActions: ["reset"] });
  await menu.open();
  click("more");
  tap("quit");
  state.hold = { phase: "in_place" };
  menu.refresh();
  expect(sure()?.textContent).toBe("Sure?");

  tap("reset");
  advance(320);
  tap("reset");

  expect(actions.reset).toHaveBeenCalledOnce();
  expect(sure()).toBeNull();
  expect(actions.quit).not.toHaveBeenCalled();
});

it.each([
  ["Cancel", () => mount.querySelector<HTMLButtonElement>(".yui-cmenu__cancel")?.click()],
  ["Escape", () => press("Escape")],
])("restores the Quit pill on %s while confirming without quitting", async (_name, dismiss) => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  tap("quit");
  state.hold = { phase: "in_place" };
  menu.refresh();
  expect(sure()?.textContent).toBe("Sure?");

  dismiss();

  expect(sure()).toBeNull();
  expect(pill("quit")?.classList.contains("is-danger")).toBe(true);
  expect(menu.isOpen()).toBe(true);
  expect(focused()).toBe("quit");
  expect(actions.quit).not.toHaveBeenCalled();
});

it("ignores repeated Enter and Space keydowns so a held key cannot auto-quit", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  pill("quit")?.focus();
  click("quit");
  state.hold = { phase: "in_place" };
  menu.refresh();

  for (const key of ["Enter", " "]) {
    const event = new KeyboardEvent("keydown", {
      key,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }

  expect(actions.quit).not.toHaveBeenCalled();
  expect(menu.isOpen()).toBe(true);
});

const heldButton = () => mount.querySelector<HTMLButtonElement>(".yui-cmenu__held");
const flyingPill = () => mount.querySelector<HTMLElement>(".yui-cmenu__flying");
const ended = (el: Element, propertyName: "transform" | "opacity") =>
  el.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName }));
const pointer = (el: Element, type: "pointerenter" | "pointerleave", pointerType: string) =>
  el.dispatchEvent(
    Object.assign(new Event(type, { bubbles: false }), { pointerType }) as PointerEvent,
  );

it.each([
  ["none", "right"],
  ["right", "right"],
  ["left", "left"],
] as const)("asks to take Quit with the column side when fold is %s and ignores repeats while asking or reaching", async (fold, side) => {
  const { menu, actions, state } = build({}, { fold });
  await menu.open();
  click("more");

  tap("quit");
  tap("quit");
  expect(actions.take.mock.calls).toEqual([[side]]);
  expect(sure()).toBeNull();
  expect(pill("quit")?.classList.contains("is-slot")).toBe(false);

  state.hold = { phase: "reach" };
  menu.refresh();
  tap("quit");
  expect(actions.take.mock.calls).toEqual([[side]]);
  expect(actions.putBack).not.toHaveBeenCalled();
});

it("opens Sure?/Cancel on in_place only when asked, and keeps it when hold clears", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");

  state.hold = { phase: "in_place" };
  menu.refresh();
  expect(sure()).toBeNull();

  state.hold = undefined;
  menu.refresh();
  tap("quit");
  expect(sure()).toBeNull();

  state.hold = { phase: "in_place" };
  menu.refresh();
  expect(sure()?.textContent).toBe("Sure?");
  expect(document.activeElement?.textContent).toBe("Cancel");

  state.hold = undefined;
  menu.refresh();
  expect(sure()?.textContent).toBe("Sure?");
});

it("turns Quit into the Put it back slot on carry with focus kept, dims other pills inert, announces status and flies the pill", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");
  const quitBefore = pill("quit")!;
  quitBefore.focus();
  click("quit");

  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();

  const slot = pill("quit")!;
  expect(slot).toBe(quitBefore);
  expect(slot.classList.contains("is-slot")).toBe(true);
  expect(slot.classList.contains("is-danger")).toBe(false);
  expect(slot.textContent).toBe("Put it back");
  expect(slot.getAttribute("aria-label")).toBe("Put it back");
  expect(slot.querySelector("svg")).toBeNull();
  expect(document.activeElement).toBe(quitBefore);

  const others = [...mount.querySelectorAll<HTMLButtonElement>(".yui-cmenu__col button")].filter(
    (b) => b.dataset.id !== "quit",
  );
  expect(others.length).toBeGreaterThan(0);
  expect(
    others.every(
      (b) =>
        b.hasAttribute("inert") &&
        b.classList.contains("is-dim") &&
        !b.hasAttribute("aria-disabled"),
    ),
  ).toBe(true);
  expect(statusRegion()?.textContent).toBe("Yui is holding Quit. Put it back, or Quit?");

  const flying = flyingPill();
  expect(flying).not.toBeNull();
  expect(menuRoot().contains(flying)).toBe(true);
  expect(flying?.closest(".yui-cmenu__col")).toBeNull();
  expect(flying?.classList.contains("is-danger")).toBe(true);
  expect(flying?.textContent).toBe("Quit");
  expect(flying?.getAttribute("aria-hidden")).toBe("true");

  ended(flying!, "transform");
  expect(flyingPill()?.style.opacity).toBe("0");
  ended(flying!, "opacity");
  expect(flyingPill()).toBeNull();
});

it("places the Quit? target on held grown to at least 44x36 about its centre and quits after closing", async () => {
  const { menu, order, state } = build();
  await menu.open();
  click("more");
  tap("quit");

  state.hold = { phase: "held", rect: { x: 190, y: 240, width: 20, height: 20 } };
  menu.refresh();

  const held = heldButton();
  expect(held).not.toBeNull();
  expect(held?.dataset.act).toBe("held");
  expect(held?.getAttribute("aria-label")).toBe("Quit?");
  expect(held?.closest(".yui-cmenu__col")).toBeNull();
  expect(
    Boolean(pill("quit")!.compareDocumentPosition(held!) & Node.DOCUMENT_POSITION_FOLLOWING),
  ).toBe(true);
  expect([held?.style.left, held?.style.top, held?.style.width, held?.style.height]).toEqual([
    "178px",
    "232px",
    "44px",
    "36px",
  ]);

  state.hold = { phase: "held", rect: { x: 200, y: 250, width: 0, height: -4 } };
  menu.refresh();
  expect([held?.style.left, held?.style.top, held?.style.width, held?.style.height]).toEqual([
    "178px",
    "230px",
    "44px",
    "36px",
  ]);

  held!.click();
  await vi.waitFor(() => expect(order).toEqual(["restore", "quit"]));
  expect(menu.isOpen()).toBe(false);
});

it("cycles focus between the slot and Quit? on Tab and arrows, swallows other keys and sends putBack on Esc", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  pill("quit")?.focus();
  click("quit");

  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();
  press("Tab");
  expect(focused()).toBe("quit");
  const home = new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(home);
  expect(home.defaultPrevented).toBe(true);
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(false);

  state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();
  const activeTag = () =>
    document.activeElement?.classList.contains("yui-cmenu__held") ? "held" : focused();
  const visited: (string | null)[] = [];
  for (const [key, shiftKey] of [
    ["Tab", false],
    ["Tab", true],
    ["ArrowRight", false],
    ["ArrowDown", false],
    ["ArrowLeft", false],
    ["ArrowUp", false],
  ] as const) {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }),
    );
    visited.push(activeTag());
  }
  expect(visited).toEqual(["held", "quit", "held", "quit", "held", "quit"]);

  press("Tab");
  expect(activeTag()).toBe("held");
  press("Escape");
  press("Escape");
  expect(actions.putBack).toHaveBeenCalledOnce();
  expect(heldButton()).toBeNull();
  expect(focused()).toBe("quit");
});

it("sends putBack once from the slot, reports mouse hover while held, and flies back on return", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  pill("quit")?.focus();
  click("quit");
  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();
  pointer(pill("quit")!, "pointerenter", "mouse");

  state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();
  const held = heldButton();
  expect(held).not.toBeNull();
  pointer(pill("quit")!, "pointerenter", "touch");
  pointer(pill("quit")!, "pointerenter", "mouse");
  pointer(pill("quit")!, "pointerleave", "mouse");
  pointer(held!, "pointerenter", "mouse");
  pointer(held!, "pointerleave", "mouse");
  expect(actions.hover.mock.calls).toEqual([["slot"], [null], ["held"], [null]]);

  tap("quit");
  tap("quit");
  pointer(pill("quit")!, "pointerenter", "mouse");
  expect(actions.putBack).toHaveBeenCalledOnce();
  expect(heldButton()).toBeNull();
  expect(actions.hover.mock.calls).toHaveLength(4);

  state.hold = { phase: "return", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();
  expect(pill("quit")?.classList.contains("is-slot")).toBe(false);
  expect(pill("quit")?.classList.contains("is-danger")).toBe(true);
  expect(mount.querySelector(".yui-cmenu__pill.is-dim")).toBeNull();
  expect(mount.querySelector(".yui-cmenu__pill[inert]")).toBeNull();
  expect(statusRegion()?.textContent).toBe("");
  expect(focused()).toBe("quit");

  const flying = flyingPill();
  expect(flying).not.toBeNull();
  ended(flying!, "opacity");
  ended(flying!, "transform");
  expect(flyingPill()).toBeNull();
});

it("restores the normal menu at once without flight when hold drops while taken", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");
  tap("quit");
  state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();
  const held = heldButton();
  expect(held).not.toBeNull();
  held!.focus();

  state.hold = undefined;
  menu.refresh();

  expect(heldButton()).toBeNull();
  expect(flyingPill()).toBeNull();
  expect(pill("quit")?.classList.contains("is-slot")).toBe(false);
  expect(pill("quit")?.classList.contains("is-danger")).toBe(true);
  expect(mount.querySelector(".yui-cmenu__pill.is-dim")).toBeNull();
  expect(statusRegion()?.textContent).toBe("");
  expect(focused()).toBe("quit");
});

const rectOf = (x: number, y: number, width: number, height: number): DOMRect =>
  ({
    x,
    y,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    width,
    height,
    toJSON: () => ({}),
  }) as DOMRect;

it("shows More with no transition on carry if the user left it, starts the flight on the slot, and lets Tab reach Quit?", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === mount) return rectOf(0, 0, 400, 600);
    if (this.dataset?.id === "quit") return rectOf(20, 100, 112, 36);
    return originalRect.call(this);
  };
  try {
    tap("quit");
    click("back");
    state.hold = { phase: "reach" };
    menu.refresh();
    state.hold = { phase: "carry", rect: { x: 160, y: 230, width: 80, height: 36 } };
    menu.refresh();

    const slot = mount.querySelector<HTMLButtonElement>(
      '.yui-cmenu__col:not(.is-leaving) [data-id="quit"]',
    );
    expect(slot).not.toBeNull();
    expect(slot?.classList.contains("is-slot")).toBe(true);
    expect(leaving()).toEqual([]);
    const flying = flyingPill();
    expect([flying?.style.left, flying?.style.top]).toEqual(["76px", "118px"]);

    state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
    menu.refresh();
    press("Tab");
    expect(document.activeElement).toBe(heldButton());
  } finally {
    HTMLElement.prototype.getBoundingClientRect = originalRect;
  }
});

it("keeps puttingBack across a late held update so Quit? stays hidden and putBack is sent only once", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  tap("quit");
  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();

  tap("quit");
  state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();

  expect(heldButton()).toBeNull();
  tap("quit");
  press("Escape");
  pointer(pill("quit")!, "pointerenter", "mouse");
  expect(actions.putBack).toHaveBeenCalledOnce();
  expect(actions.hover).not.toHaveBeenCalled();
});

it("reports slot hover once at held when a mouse pointer rested on Quit through the take", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");

  pointer(pill("quit")!, "pointerenter", "mouse");
  tap("quit");
  state.hold = { phase: "reach" };
  menu.refresh();
  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();
  expect(actions.hover).not.toHaveBeenCalled();

  state.hold = { phase: "held", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();
  menu.refresh();
  expect(actions.hover.mock.calls).toEqual([["slot"]]);
});

it("moves focus to the slot on carry when focus sat on another pill", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");
  pill("threads")?.focus();

  tap("quit");
  state.hold = { phase: "reach" };
  menu.refresh();
  state.hold = { phase: "carry", rect: { x: 180, y: 240, width: 80, height: 36 } };
  menu.refresh();

  expect(document.activeElement).toBe(pill("quit"));
});

it("sets the flying pill's start and end transforms from slot centre to carry rect and clamps zero height", async () => {
  const { menu, state } = build();
  await menu.open();
  click("more");
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === mount) return rectOf(0, 0, 400, 600);
    if (this.dataset?.id === "quit") return rectOf(20, 100, 112, 36);
    return originalRect.call(this);
  };
  let startStyle = "";
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (
        r.target instanceof Element &&
        r.target.classList.contains("yui-cmenu__flying") &&
        r.oldValue &&
        !startStyle
      ) {
        startStyle = r.oldValue;
      }
    }
  });
  observer.observe(menuRoot(), {
    subtree: true,
    attributes: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });
  try {
    tap("quit");
    state.hold = { phase: "carry", rect: { x: 160, y: 230, width: 40, height: 18 } };
    menu.refresh();
    await Promise.resolve();

    expect(startStyle).toContain("transform: translate(0px, 0px) translate(-50%, -50%) scale(1);");
    expect(flyingPill()?.style.transform).toBe(
      "translate(104px, 121px) translate(-50%, -50%) scale(0.5)",
    );

    state.hold = undefined;
    menu.refresh();
    tap("quit");
    state.hold = { phase: "carry", rect: { x: 160, y: 230, width: 0, height: 0 } };
    menu.refresh();
    expect(flyingPill()?.style.transform).toBe(
      "translate(84px, 112px) translate(-50%, -50%) scale(1)",
    );
  } finally {
    observer.disconnect();
    HTMLElement.prototype.getBoundingClientRect = originalRect;
  }
});

it("sends putBack once on Esc during reach and leaves Quit pickable again when reach drops", async () => {
  const { menu, actions, state } = build();
  await menu.open();
  click("more");
  tap("quit");
  state.hold = { phase: "reach" };
  menu.refresh();

  press("Escape");
  press("Escape");
  expect(actions.putBack).toHaveBeenCalledOnce();
  expect(menu.isOpen()).toBe(true);

  state.hold = undefined;
  menu.refresh();
  expect(pill("quit")?.classList.contains("is-slot")).toBe(false);
  expect(pill("quit")?.classList.contains("is-danger")).toBe(true);
  expect(mount.querySelector(".yui-cmenu__pill.is-dim")).toBeNull();

  tap("quit");
  expect(actions.take.mock.calls).toEqual([["right"], ["right"]]);
});

it.each([
  ["right", "ArrowRight", "ArrowLeft"],
  ["left", "ArrowLeft", "ArrowRight"],
] as const)("moves from the column next to her to the outer one as they stand on her %s, and opens Rest in the outer one", async (fold, out, back) => {
  const { menu } = build({}, { fold });
  await menu.open();
  const opened = [shown(), focused()];

  press(out);
  const outer = focused();
  press(back);
  const inner = focused();
  press("Tab");
  const tabbed = focused();
  click("rest");

  expect(opened).toEqual([TOP, "talk"]);
  expect([outer, inner, tabbed]).toEqual(["rest", "talk", "things"]);
  expect([labels("right"), labels("left")[0]]).toEqual([TOP.right, "Back"]);
});

it("draws the Put it back slot in the column next to her, every other pill of both columns inert, while both stand on her left", async () => {
  const { menu, actions, state } = build({}, { fold: "left" });
  await menu.open();
  click("more");
  tap("quit");

  state.hold = { phase: "carry", rect: { x: 160, y: 230, width: 80, height: 36 } };
  menu.refresh();

  expect(actions.take.mock.calls).toEqual([["left"]]);
  const slot = mount.querySelector(".yui-cmenu__col--right [data-id='quit']");
  expect([slot?.classList.contains("is-slot"), slot?.textContent]).toEqual([true, "Put it back"]);
  const live = [...mount.querySelectorAll<HTMLButtonElement>(".yui-cmenu__col button")];
  expect(live.filter((b) => !b.hasAttribute("inert")).map((b) => b.dataset.id)).toEqual(["quit"]);
  expect(pill("body")?.classList.contains("is-dim")).toBe(true);
});
