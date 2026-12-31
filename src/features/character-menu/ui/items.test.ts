import { beforeEach, expect, it } from "vitest";
import type { MenuState } from "../../../io/bridge/settings-bridge";
import type { RestState } from "../../../settings/rest/rest-choices";
import { setLocale } from "../../../ui/i18n";
import { listItems, moreRightItems, topItems } from "./items";

beforeEach(() => setLocale("en"));

const state = (over: Partial<MenuState> = {}): MenuState => ({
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
  body: "natsume",
  voices: [
    { id: "", label: "" },
    { id: "v1", label: "Soft" },
  ],
  voice: "",
  pace: "normal",
  waiting: 2,
  lettersUnread: 0,
  attitude: null,
  ...over,
});

const ids = (items: { id: string }[]) => items.map((i) => i.id);

it.each([
  ["main", ["talk", "things", "listen"]],
  ["bound", ["talk", "things"]],
] as const)("the %s window's right column holds %j", (kind, right) => {
  const top = topItems(kind, state());

  expect(ids(top.right)).toEqual(right);
  expect(ids(top.left)).toEqual(["rest", "step_aside", "more"]);
});

it("names Things to do as the input's list button does", () => {
  const item = topItems("main", state()).right.find((i) => i.id === "things");

  expect(item).toMatchObject({ label: "Things to do", glyph: "things", role: "action" });
});

it("ends main's More with Quit under its power glyph", () => {
  expect(moreRightItems("main", state()).at(-1)).toMatchObject({
    label: "Quit",
    glyph: "quit",
    role: "danger",
  });
});

it("gives step_aside role action and sets click_through on from state", () => {
  const off = listItems("more", state({ clickThrough: false }));
  const on = listItems("more", state({ clickThrough: true }));

  expect(topItems("main", state()).left.find((i) => i.id === "step_aside")?.role).toBe("action");
  expect([
    off.find((i) => i.id === "click_through")?.role,
    off.find((i) => i.id === "click_through")?.on,
    on.find((i) => i.id === "click_through")?.on,
  ]).toEqual(["toggle", false, true]);
});

it("marks each top-level toggle with its state", () => {
  const top = topItems("main", state({ talk: true, listen: false }));

  expect([...top.right, ...top.left].map((i) => [i.label, i.on])).toEqual([
    ["Talk", true],
    ["Things to do", undefined],
    ["Listen", false],
    ["Rest", false],
    ["Step aside", undefined],
    ["More", undefined],
  ]);
});

it("writes On under a toggle that is on, but not under Talk, whose open input shows it", () => {
  const on = state({ talk: true, clickThrough: true, listen: true });
  const items = [...topItems("main", on).right, ...listItems("more", on)];

  expect(items.filter((i) => i.role === "toggle").map((i) => [i.id, i.value])).toEqual([
    ["talk", undefined],
    ["listen", "On"],
    ["click_through", "On"],
  ]);
});

it.each([
  ["the chosen body, no voice and the pace", {}, ["Natsume", "None", "Normal"]],
  ["a voice and another pace", { voice: "v1", pace: "high" }, ["Natsume", "Soft", "More"]],
  [
    "nothing for a body or voice its list does not hold",
    { body: "gone", voice: "gone" },
    [undefined, undefined, "Normal"],
  ],
] as const)("shows %s under Body, Voice and Pace", (_name, over, values) => {
  const items = listItems("more", state(over));

  expect(items.filter((i) => i.role === "list").map((i) => i.value)).toEqual(values);
});

const clock = (h: number, m: number, day = 26) => new Date(2026, 10, day, h, m).getTime();

it.each([
  ["off", null, clock(21, 10), ["Rest", undefined, false]],
  [
    "resting until morning",
    { kind: "rest", choice: "morning", startedAt: clock(21, 10), endsAt: clock(8, 0, 27) },
    clock(21, 10),
    ["Rest", "Until 08:00", true],
  ],
  [
    "seven minutes into Focus 50",
    { kind: "focus", choice: "focus_50", startedAt: clock(14, 0), endsAt: clock(14, 50) },
    clock(14, 7),
    ["Focus", "43 min left", true],
  ],
  [
    "resting until the user turns it off",
    { kind: "rest", choice: "until_off", startedAt: clock(21, 10) },
    clock(21, 12),
    ["Rest", "On", true],
  ],
  [
    "in a quiet span",
    { kind: "quiet", endsAt: clock(12, 0) },
    clock(10, 20),
    ["Quiet", "Until 12:00", false],
  ],
  ["in an all-day quiet span", { kind: "quiet" }, clock(10, 20), ["Quiet", undefined, false]],
] as const)("labels Rest %s and opens its list", (_name, rest, now, [label, value, on]) => {
  const item = topItems("main", state({ rest: rest as RestState | null }), now).left[0]!;

  expect([item.role, item.label, item.value, item.on === true]).toEqual(["list", label, value, on]);
});

it("labels Rest with the break's time left, in the off look, over a quiet span", () => {
  const over = {
    rest: { kind: "quiet", endsAt: clock(16, 0) } as const,
    focusBreak: { endsAt: clock(15, 0) },
  };

  const item = topItems("main", state(over), clock(14, 57)).left[0]!;

  expect([item.label, item.value, item.on === true]).toEqual(["Break", "3 min left", false]);
});

const OFF_ROWS = [
  ["back", "Back"],
  ["action", "For 1 hour"],
  ["action", "Until tonight"],
  ["action", "Until tomorrow morning"],
  ["action", "Until I turn it off"],
  ["divider", ""],
  ["action", "Focus 25 min"],
  ["action", "Focus 50 min"],
];

it.each([
  ["off at 21:10", null, clock(21, 10), OFF_ROWS],
  ["off at 00:30", null, clock(0, 30), OFF_ROWS.filter(([, label]) => label !== "Until tonight")],
  ["in a quiet span", { kind: "quiet", endsAt: clock(12, 0) }, clock(10, 20), OFF_ROWS],
  [
    "resting until morning",
    { kind: "rest", choice: "morning", startedAt: clock(21, 10), endsAt: clock(8, 0, 27) },
    clock(21, 10),
    [
      ["back", "Back"],
      ["status", "Resting until 08:00"],
      ["action", "End now"],
      ["action", "For 1 hour"],
      ["action", "Until tonight"],
      ["action", "Until I turn it off"],
      ["divider", ""],
      ["action", "Focus 25 min"],
      ["action", "Focus 50 min"],
    ],
  ],
  [
    "in Focus 25",
    { kind: "focus", choice: "focus_25", startedAt: clock(21, 10), endsAt: clock(21, 35) },
    clock(21, 17),
    [
      ["back", "Back"],
      ["status", "Focus · 18 min left"],
      ["action", "End now"],
      ["action", "For 1 hour"],
      ["action", "Until tonight"],
      ["action", "Until tomorrow morning"],
      ["action", "Until I turn it off"],
      ["divider", ""],
      ["action", "Focus 50 min"],
    ],
  ],
  [
    "resting until the user turns it off",
    { kind: "rest", choice: "until_off", startedAt: clock(21, 10) },
    clock(21, 12),
    [
      ["back", "Back"],
      ["status", "Resting"],
      ["action", "End now"],
      ["action", "For 1 hour"],
      ["action", "Until tonight"],
      ["action", "Until tomorrow morning"],
      ["divider", ""],
      ["action", "Focus 25 min"],
      ["action", "Focus 50 min"],
    ],
  ],
] as const)("the Rest list %s holds its rows", (_name, rest, now, rows) => {
  const items = listItems("rest", state({ rest: rest as RestState | null }), now);

  expect(items.map((i) => [i.role, i.label])).toEqual(rows);
});

it("the Rest list in a break holds its time, End now and both Focus rows", () => {
  const over = { focusBreak: { endsAt: clock(15, 0) } };

  const items = listItems("rest", state(over), clock(14, 57));

  expect(items.map((i) => [i.role, i.label])).toEqual([
    ["back", "Back"],
    ["status", "Break · 3 min left"],
    ["action", "End now"],
    ["divider", ""],
    ["action", "Focus 25 min"],
    ["action", "Focus 50 min"],
  ]);
});

it("holds her choices, Click-through and Settings under Back in More's left column", () => {
  expect(ids(listItems("more", state()))).toEqual([
    "back",
    "body",
    "voice",
    "pace",
    "click_through",
    "settings",
  ]);
});

it.each([
  ["body", ["back", "body:yui", "body:natsume", "body-more"], "body:natsume", ["Yui", "Natsume"]],
  ["voice", ["back", "voice:", "voice:v1", "voice-more"], "voice:", ["None", "Soft"]],
  [
    "pace",
    ["back", "pace:low", "pace:normal", "pace:high"],
    "pace:normal",
    ["Less", "Normal", "More"],
  ],
] as const)("the %s list holds %j and marks the current choice", (list, all, current, labels) => {
  const items = listItems(list, state());

  expect(ids(items)).toEqual(all);
  expect(items.filter((i) => i.on).map((i) => i.id)).toEqual([current]);
  expect(items.filter((i) => i.role === "choice").map((i) => i.label)).toEqual(labels);
});

const options = Array.from({ length: 30 }, (_, i) => ({ id: `o${i + 1}`, label: `O${i + 1}` }));

it.each([
  ["body", "o30", "bodies", ["o1", "o2", "o3", "o4", "o30"]],
  ["body", "o3", "bodies", ["o1", "o2", "o3", "o4", "o5"]],
  ["voice", "o30", "voices", ["o1", "o2", "o3", "o4", "o30"]],
] as const)("the %s list of 30 shows five with the current %s among them, then More…", (list, current, key, shown) => {
  const items = listItems(list, state({ [key]: options, [list]: current }));

  expect(ids(items)).toEqual(["back", ...shown.map((id) => `${list}:${id}`), `${list}-more`]);
});

it("names the Settings, Back and More… pills by what they do", () => {
  const aria = (items: { id: string; aria?: string }[], id: string) =>
    items.find((i) => i.id === id)?.aria;

  expect(aria(listItems("more", state()), "settings")).toBe("Settings, opens the settings window");
  expect(aria(listItems("body", state()), "back")).toBe("Back to the menu");
  expect(aria(listItems("body", state()), "body-more")).toBe("More bodies, opens Settings");
  expect(aria(listItems("voice", state()), "voice-more")).toBe("More voices, opens Settings");
});
