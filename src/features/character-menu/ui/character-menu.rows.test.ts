// @vitest-environment jsdom
// A menu of rows another feature writes, drawn and picked in the Character menu.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { type CharacterMenu, channels, type MenuRows } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createCharacterMenu, MENU_PILLS } from "./character-menu";

let mount: HTMLElement;
let menu: ReturnType<typeof createCharacterMenu>;

beforeEach(() => {
  setLocale("en");
  document.body.innerHTML = "";
  mount = document.createElement("div");
  document.body.append(mount);
});
afterEach(() => menu.dispose());

const ask = (id: string, label: string) => ({
  id,
  label,
  question: `${label}, sure?`,
  note: "What was already sent can't be called back.",
  confirm: "Delete",
});
const FORGET = {
  id: "forget",
  icon: "bin",
  label: "Delete memories",
  choices: [ask("hour", "Last hour"), ask("all", "Everything")],
};
const MENU: MenuRows = {
  label: "Remembering menu",
  status: "Remembering apps and windows",
  rows: [
    { id: "pause", icon: "pause", label: "Pause" },
    FORGET,
    { id: "app", icon: "hide", label: "Don't remember this app", value: "Sketchbook" },
    { id: "settings", icon: "gear", label: "Settings", closes: true },
  ],
  announcement: "",
};

async function open(first: MenuRows = MENU) {
  let state = first;
  const calls: string[] = [];
  const nothing = (): void => {};
  menu = createCharacterMenu({
    mount,
    kind: () => "main",
    name: () => "Yui",
    read: () => state,
    place: async () => ({
      fold: "none",
      columns: { right: { left: 288, width: 240 }, left: { left: 8, width: 0 } },
      top: 30,
      crowded: false,
      chest: { x: 200, y: 41 },
      head: 90,
    }),
    restore: async () => void calls.push("restored"),
    actions: {
      talk: nothing,
      things: nothing,
      rest: nothing,
      stepAside: nothing,
      clickThrough: nothing,
      listen: nothing,
      settings: nothing,
      body: nothing,
      voice: nothing,
      pace: nothing,
      threads: nothing,
      letters: nothing,
      unified: nothing,
      reset: nothing,
      turnOff: nothing,
      quit: nothing,
      take: nothing,
      putBack: nothing,
      hover: nothing,
      row: (id: string) => void calls.push(id),
    },
    onBlur: () => nothing,
  } as Parameters<typeof createCharacterMenu>[0]);
  await menu.open();
  return {
    calls,
    set(next: Partial<MenuRows>) {
      state = { ...state, ...next };
      menu.refresh();
    },
  };
}

const drawn = () =>
  [...mount.querySelectorAll<HTMLElement>(".yui-cmenu__col > *")].map((el) => el.textContent);
const button = (label: string) =>
  [...mount.querySelectorAll<HTMLButtonElement>(".yui-cmenu__col button")].find((b) =>
    b.textContent?.startsWith(label),
  );
const focused = () => document.activeElement?.textContent;
const press = (key: string) =>
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
/** A mouse click; `count` is 2 on the second click of a double-click. */
const tap = (label: string, count = 1) =>
  button(label)?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: count }));

it("draws the state line over the four pills in one column, with focus on the first pill and no name", async () => {
  await open();

  expect(drawn()).toEqual([
    "Remembering apps and windows",
    "Pause",
    "Delete memories",
    "Don't remember this appSketchbook",
    "Settings",
  ]);
  expect([
    mount.querySelectorAll(".yui-cmenu__col").length,
    mount.querySelector(".yui-cmenu")?.getAttribute("aria-label"),
    focused(),
    mount.querySelector(".yui-cmenu__plate"),
  ]).toEqual([1, "Remembering menu", "Pause", null]);
});

it("draws a trouble as the first pill, its fix under it", async () => {
  await open({
    ...MENU,
    status: undefined,
    rows: [
      { id: "fix", icon: "note-fail", label: "Refused", value: "Change key", tone: "trouble" },
      ...MENU.rows,
    ],
  });

  expect([
    drawn()[0],
    focused(),
    mount.querySelector(".yui-cmenu__pill svg")?.getAttribute("data-icon"),
  ]).toEqual(["RefusedChange key", "RefusedChange key", "note-fail"]);
});

it("turns a pill into its choices in place, then asks with Cancel first and focused, and runs the pick once", async () => {
  const { calls } = await open();

  button("Delete memories")?.click();
  expect([drawn()[2], focused()]).toEqual(["Last hourEverything", "Last hour"]);

  button("Everything")?.click();
  expect([drawn()[2], focused(), calls]).toEqual([
    "Everything, sure?What was already sent can't be called back.CancelDelete",
    "Cancel",
    [],
  ]);

  button("Delete")?.click();
  expect([calls, drawn()[2], focused()]).toEqual([["all"], "Delete memories", "Delete memories"]);
});

it("never confirms on the second click of a double-click", async () => {
  const { calls } = await open();

  tap("Delete memories");
  tap("Last hour", 2);
  expect(drawn()[2]).toBe("Last hourEverything");
  tap("Last hour");
  tap("Delete", 2);

  expect([calls, focused()]).toEqual([[], "Cancel"]);
});

it("steps back one step on each Esc, from the question to the choices to the pill, then closes", async () => {
  const { calls } = await open();
  button("Delete memories")?.click();
  button("Everything")?.click();

  press("Escape");
  const atChoices = focused();
  press("Escape");
  const atPill = focused();
  press("Escape");

  await vi.waitFor(() => expect(calls).toEqual(["restored"]));
  expect([atChoices, atPill]).toEqual(["Everything", "Delete memories"]);
});

it("moves between two choices with ← and →, and leaves them with ↓", async () => {
  await open();
  button("Delete memories")?.click();

  press("ArrowRight");
  const second = focused();
  press("ArrowDown");

  expect([second, focused(), drawn()[2]]).toEqual([
    "Everything",
    "Don't remember this appSketchbook",
    "Delete memories",
  ]);
});

it("runs a plain pick with the menu open and a closing one once the menu has closed", async () => {
  const { calls } = await open();

  button("Pause")?.click();
  button("Settings")?.click();

  await vi.waitFor(() => expect(calls).toEqual(["pause", "restored", "settings"]));
});

it("redraws from a new state, keeps the focus on the same pill, and reads the result out", async () => {
  const { set } = await open();
  const status = () => mount.querySelector("[role=status]")?.textContent;
  button("Delete memories")?.focus();

  set({
    rows: [
      { id: "pause", icon: "play", label: "Resume" },
      { ...FORGET, value: "Not everything was deleted", tone: "failed" },
    ],
    announcement: "Not everything was deleted",
  });

  expect([drawn(), focused(), status()]).toEqual([
    ["Remembering apps and windows", "Resume", "Delete memoriesNot everything was deleted"],
    "Delete memoriesNot everything was deleted",
    "Not everything was deleted",
  ]);
});

it("takes the pointer on the pills and on the question card", async () => {
  await open();
  const hit = () => [...mount.querySelectorAll(MENU_PILLS)].map((el) => el.textContent);
  button("Delete memories")?.click();
  button("Last hour")?.click();

  expect(hit()[1]).toBe("Last hour, sure?What was already sent can't be called back.CancelDelete");
});

it.each([
  [true, "menuitemcheckbox", "true", true],
  [false, "menuitemcheckbox", "false", false],
  ["mixed" as const, "menuitemcheckbox", "mixed", false],
  [undefined, "menuitem", null, false],
])("decodes checked=%s through the bridge and sets role, aria-checked and the rose fill", async (checked, role, ariaChecked, filled) => {
  let decoded: CharacterMenu | undefined;
  channels.CharacterMenu.read(
    {
      type: "state",
      id: "main#1",
      state: {
        ...MENU,
        rows: [
          {
            id: "picture",
            icon: "capture",
            label: "Window picture",
            value: "On",
            ...(checked === undefined ? {} : { checked }),
          },
        ],
      },
    },
    (message) => {
      decoded = message;
    },
  );
  expect(decoded?.type).toBe("state");
  await open((decoded as Extract<CharacterMenu, { type: "state" }>).state as MenuRows);

  const pill = button("Window picture");
  expect([
    pill?.getAttribute("role"),
    pill?.getAttribute("aria-checked"),
    pill?.classList.contains("is-on"),
  ]).toEqual([role, ariaChecked, filled]);
});
