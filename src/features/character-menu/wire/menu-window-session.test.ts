// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../ui/character-menu.css", () => ({}));

import type { ScreenRect } from "../../../contract";
import type { CharacterMenu } from "../../../io/bridge/settings-bridge";
import { setLocale } from "../../../ui/i18n";
import { createMenuWindowSession } from "./menu-window-session";

const STATE = {
  things: "ready",
  talk: false,
  rest: null,
  clickThrough: false,
  listen: false,
  unified: false,
  bodies: [],
  body: "",
  voices: [],
  voice: "",
  pace: "normal",
  waiting: 0,
  lettersUnread: 0,
  attitude: null,
};

// Her 100x200 window: the columns, unmeasured in jsdom, reach 88px each side of her centre with 36px
// for the bow and the shadow, and her name block needs the window grown 78px above hers.
const open = (n: number) => ({
  type: "open",
  id: `main#${n}`,
  kind: "main",
  name: "Yui",
  state: STATE,
  frame: { x: 670, y: 300, width: 100, height: 200 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 },
  head: 40,
  nameTop: 20,
  chest: { x: 50, y: 100 },
  hitTest: {
    hysteresis_margin_px: 12,
    poll_interval_ms: 50,
    debounce_samples: 2,
    alpha_threshold: 0.1,
  },
});
const RECT = { x: 596, y: 222, width: 248, height: 278 };

let app: HTMLElement;
const sessions: ReturnType<typeof createMenuWindowSession>[] = [];

beforeEach(() => {
  setLocale("en");
  document.body.innerHTML = "";
  app = document.createElement("div");
  document.body.append(app);
});
afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  vi.useRealTimers();
});

function wired() {
  const calls: unknown[] = [];
  let blur: () => void = () => {};
  let over: (x: number, y: number, margin: number) => boolean = () => false;
  let lastFrame: ScreenRect = { x: 0, y: 0, width: 0, height: 0 };
  const win = {
    setFrame: vi.fn(async (rect: ScreenRect) => {
      lastFrame = rect;
      calls.push(["frame", rect]);
    }),
    frame: vi.fn(async () => lastFrame),
    show: vi.fn(async () => void calls.push("show")),
    setFocus: vi.fn(async () => void calls.push("focus")),
    // Hiding the focused window blurs it.
    hide: vi.fn(async () => {
      calls.push("hide");
      blur();
    }),
    clickThrough: (opts: { isOverInteractive(x: number, y: number, margin: number): boolean }) => {
      over = opts.isOverInteractive;
      return {
        start: () => void calls.push("start"),
        stop: () => void calls.push("stop"),
      };
    },
  };
  const session = createMenuWindowSession({
    mount: app,
    win,
    emit: (message) => void calls.push(["emit", message]),
  });
  sessions.push(session);
  blur = session.blur;
  const emits = () =>
    calls
      .filter((c): c is [string, unknown] => Array.isArray(c) && c[0] === "emit")
      .map((c) => c[1]);
  return {
    calls,
    win,
    emits,
    isOver: (x: number, y: number, margin = 0) => over(x, y, margin),
    deliver: (message: unknown) => session.receive(message as CharacterMenu),
    blur: () => blur(),
    shown: (n: number) =>
      vi.waitFor(() => expect(emits()).toContainEqual({ type: "shown", id: `main#${n}` })),
  };
}

const pill = (id: string) => app.querySelector<HTMLButtonElement>(`[data-id="${id}"]`);
const press = (key: string) =>
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

it("places its window beside her while hidden, then shows it, takes focus, starts click-through and reports shown", async () => {
  const { calls, deliver, shown } = wired();

  deliver(open(1));

  await shown(1);
  expect(calls).toEqual([
    ["frame", RECT],
    "show",
    "focus",
    "start",
    ["emit", { type: "shown", id: "main#1" }],
  ]);
  expect([app.style.left, app.style.top, app.style.width, app.style.height]).toEqual([
    "74px",
    "78px",
    "100px",
    "200px",
  ]);
});

it("sends a pick to the pet that opened it, and redraws from the state the pet sends back", async () => {
  const { emits, deliver, shown } = wired();
  deliver(open(1));
  await shown(1);

  pill("listen")?.click();
  deliver({ type: "state", id: "main#1", state: { ...STATE, listen: true } });

  expect([emits().at(-1), pill("listen")?.getAttribute("aria-checked")]).toEqual([
    { type: "action", id: "main#1", action: "listen", value: true },
    "true",
  ]);
});

it.each([
  [
    "a close request",
    false,
    (h: ReturnType<typeof wired>) => h.deliver({ type: "close", id: "main#1" }),
    [],
  ],
  ["Esc", true, () => press("Escape"), []],
  [
    "Step aside",
    false,
    () => pill("step_aside")?.click(),
    [["emit", { type: "action", id: "main#1", action: "stepAside" }]],
  ],
  ["its window losing focus", false, (h: ReturnType<typeof wired>) => h.blur(), []],
])("on %s stops click-through, hides and reports closed with refocus %s", async (_name, refocus, act, extra) => {
  const handle = wired();
  handle.deliver(open(1));
  await handle.shown(1);
  handle.calls.length = 0;

  act(handle);

  const expected = ["stop", "hide", ["emit", { type: "closed", id: "main#1", refocus }], ...extra];
  await vi.waitFor(() => expect(handle.calls).toHaveLength(expected.length));
  expect(handle.calls).toEqual(expected);
});

it("flips a toggle at once on each press, before the pet sends its state", async () => {
  const { emits, deliver, shown } = wired();
  deliver(open(1));
  await shown(1);

  pill("listen")?.click();
  const first = pill("listen")?.getAttribute("aria-checked");
  pill("listen")?.click();

  expect([first, emits().slice(1)]).toEqual([
    "true",
    [
      { type: "action", id: "main#1", action: "listen", value: true },
      { type: "action", id: "main#1", action: "listen", value: false },
    ],
  ]);
});

it("sends a Letters pick to the pet after it closes the menu", async () => {
  const { emits, deliver, shown } = wired();
  deliver(open(1));
  await shown(1);

  pill("more")?.click();
  pill("letters")?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(emits()).toEqual([
    { type: "shown", id: "main#1" },
    { type: "closed", id: "main#1", refocus: true },
    { type: "action", id: "main#1", action: "letters" },
  ]);
});

it("sends a closing pick to the first pet after another open took the window", async () => {
  const { emits, deliver, shown } = wired();
  deliver(open(1));
  await shown(1);

  pill("things")?.click();
  deliver(open(2));

  await shown(2);
  expect(emits()).toEqual([
    { type: "shown", id: "main#1" },
    { type: "closed", id: "main#1", refocus: true },
    { type: "action", id: "main#1", action: "things" },
    { type: "shown", id: "main#2" },
  ]);
});

it("hands its window to the latest of several opens, reporting each one it closed or skipped", async () => {
  const { emits, deliver, shown, win } = wired();
  deliver(open(1));
  await shown(1);

  deliver(open(2));
  deliver(open(3));

  await shown(3);
  expect(emits()).toEqual([
    { type: "shown", id: "main#1" },
    { type: "closed", id: "main#1", refocus: false },
    { type: "closed", id: "main#2", refocus: false },
    { type: "shown", id: "main#3" },
  ]);
  expect(win.show).toHaveBeenCalledTimes(2);
});

it("reports closed without refocus when its window cannot show", async () => {
  const { calls, emits, deliver, win } = wired();
  win.show.mockRejectedValueOnce(new Error("no window"));

  deliver(open(1));

  await vi.waitFor(() => expect(emits()).toHaveLength(1));
  expect(emits()).toEqual([{ type: "closed", id: "main#1", refocus: false }]);
  expect(calls).toContain("hide");
  expect(pill("talk")).toBeNull();
});

it("emits take when Quit is clicked, treats the held Quit? button as interactive and emits quit after closed", async () => {
  const { emits, deliver, shown, isOver } = wired();
  deliver(open(1));
  await shown(1);

  pill("more")?.click();
  pill("quit")?.click();
  expect(emits()).toContainEqual({ type: "action", id: "main#1", action: "take", value: "right" });

  deliver({
    type: "state",
    id: "main#1",
    state: { ...STATE, hold: { phase: "held", rect: { x: 160, y: 220, width: 80, height: 36 } } },
  });
  const held = app.querySelector<HTMLButtonElement>(".yui-cmenu__held");
  expect(held).not.toBeNull();
  held!.getBoundingClientRect = () =>
    ({
      left: 160,
      top: 220,
      right: 240,
      bottom: 256,
      width: 80,
      height: 36,
      x: 160,
      y: 220,
      toJSON: () => ({}),
    }) as DOMRect;
  expect([isOver(200, 238, 0), isOver(10, 10, 0)]).toEqual([true, false]);

  held!.click();
  await vi.waitFor(() =>
    expect(emits().slice(-2)).toEqual([
      { type: "closed", id: "main#1", refocus: true },
      { type: "action", id: "main#1", action: "quit" },
    ]),
  );
});

it("carries a menu of rows in the same window, and hands it over to her Character menu", async () => {
  const { emits, deliver, shown } = wired();
  const rows = {
    label: "Remembering menu",
    status: "Paused",
    rows: [{ id: "pause", icon: "play", label: "Resume" }],
    announcement: "",
  };
  deliver({ ...open(1), state: rows });
  await shown(1);
  const first = [...app.querySelectorAll("button")].map((b) => b.textContent);

  pill("pause")?.click();
  deliver(open(2));
  await shown(2);

  expect([first, pill("pause"), pill("talk")?.textContent]).toEqual([["Resume"], null, "Talk"]);
  expect(emits()).toEqual([
    { type: "shown", id: "main#1" },
    { type: "action", id: "main#1", action: "row", value: "pause" },
    { type: "closed", id: "main#1", refocus: false },
    { type: "shown", id: "main#2" },
  ]);
});
